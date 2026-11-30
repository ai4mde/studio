import { useProjectReleases, type Release } from "$lib/features/releases/queries";
import { Button, Modal, ModalClose, ModalDialog, FormControl, FormLabel, Input, Divider, Select, Option, Dropdown, MenuButton, Menu, MenuItem, IconButton } from "@mui/joy";
import { MoreHorizontal, X } from "lucide-react";
import React, { useState } from "react";
import { queryClient } from "$shared/hooks/queryClient";
import { useMutation } from "@tanstack/react-query";
import FileUpload from "$shared/components/ui/FileUpload";
import {
    createRelease as createReleaseApi,
    deleteRelease,
    exportRelease,
    importRelease as importReleaseApi,
    restoreRelease,
    mergeReleases,
} from "../../../../api/metadata/releases";

type Props = {
    project: string;
};

type ReleaseMode = "project" | "file";

type ReleaseInput = {
    name: string;
    project: string;
    release_notes: string[];
};

type FileReleaseInput = {
    name: string;
    file: File;
    release_notes: string[];
};

// The new backend puts error messages in "message"
const errorMessage = (error: any, fallback: string) =>
    error?.response?.data?.message ||
    error?.response?.data?.detail ||
    fallback;

export const ShowReleases: React.FC<Props> = ({ project }) => {
    const [releases, isSuccessReleases, isLoadingReleases] = useProjectReleases(project);

    const [releaseNotesData, setReleaseNotesData] = useState<string[] | null>(null);
    const [showReleaseNotesModal, setShowReleaseNotesModal] = useState(false);

    const [showNewReleaseModal, setShowNewReleaseModal] = useState(false);
    const [releaseNotes, setReleaseNotes] = useState<string[]>([]);
    const [newNote, setNewNote] = useState("");

    const [mode, setMode] = useState<ReleaseMode>("project");

    const [releaseFileToImport, setReleaseFileToImport] = useState<File | null>(null);
    const [importError, setImportError] = useState<string | null>(null);

    const [mergeBase, setMergeBase] = useState<Release | null>(null);
    const [mergeWithId, setMergeWithId] = useState<string | null>(null);
    const [mergeName, setMergeName] = useState("");
    const [mergeError, setMergeError] = useState<string | null>(null);
    const [isMerging, setIsMerging] = useState(false);
    const [mergeNotes, setMergeNotes] = useState<string[]>([]);
    const [mergeNewNote, setMergeNewNote] = useState("");

    const refreshReleases = () =>
        queryClient.invalidateQueries({ queryKey: ["project", project, "releases"] });

    const showReleaseNotes = (notes: string[]) => {
        setReleaseNotesData(notes);
        setShowReleaseNotesModal(true);
    };

    const closeReleaseNotes = () => {
        setReleaseNotesData(null);
        setShowReleaseNotesModal(false);
    };

    const handleAddReleaseNote = () => {
        if (newNote.trim() === "") return;
        setReleaseNotes([...releaseNotes, newNote.trim()]);
        setNewNote("");
    };

    const handleDeleteReleaseNote = (index: number) => {
        setReleaseNotes(releaseNotes.filter((_, i) => i !== index));
    };

    const openMergeModal = (release: Release) => {
        setMergeBase(release);
        setMergeWithId(null);
        setMergeName("");
        setMergeError(null);
        setMergeNotes([]);
        setMergeNewNote("");
    };

    const closeMergeModal = () => setMergeBase(null);

    const handleMerge = async () => {
        if (!mergeBase || !mergeWithId || !mergeName.trim()) {
            setMergeError("Choose a version and enter a name.");
            return;
        }
        setIsMerging(true);
        setMergeError(null);
        try {
            await mergeReleases({
                ground_truth_id: mergeBase.id,
                incoming_id: mergeWithId,
                name: mergeName.trim(),
                description: "",
                release_notes: mergeNotes,
            });
            await refreshReleases();
            closeMergeModal();
        } catch (error: any) {
            const data = error?.response?.data;
            setMergeError(
                data?.resolution
                    ? `${data.message} ${data.resolution}`
                    : errorMessage(error, "Merging the versions failed."),
            );
        } finally {
            setIsMerging(false);
        }
    };

    const closeNewReleaseModal = () => {
        setShowNewReleaseModal(false);
        setReleaseNotes([]);
        setNewNote("");
        setMode("project");
        setReleaseFileToImport(null);
        setImportError(null);
    };

    const handleReleaseFileChange = (file: File | null) => {
        setReleaseFileToImport(file);
        setImportError(null);
    };

    const createRelease = useMutation({
        mutationFn: async (releaseInput: ReleaseInput) => {
            try {
                await createReleaseApi({
                    project_id: releaseInput.project,
                    name: releaseInput.name,
                    description: "",
                    release_notes: releaseInput.release_notes as any,
                });
                await refreshReleases();
            } catch (error: any) {
                throw new Error(errorMessage(error, "Failed to create release."));
            }
        },
    });

    const importRelease = useMutation({
        mutationFn: async ({ name, file }: FileReleaseInput) => {
            try {
                await importReleaseApi(project, file, name);
                await refreshReleases();
            } catch (error: any) {
                throw new Error(errorMessage(error, "Failed to import release."));
            }
        },
    });

    const handleProjectRelease = async (name: string) => {
        await createRelease.mutateAsync({ name, project, release_notes: releaseNotes });
    };

    // The backend reads and validates the uploaded files itself
    const handleFileRelease = async (name: string) => {
        if (!releaseFileToImport) {
            setImportError("Please choose a JSON file.");
            return false;
        }
        await importRelease.mutateAsync({
            name,
            file: releaseFileToImport,
            release_notes: [],
        });
        return true;
    };

    const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
        e.preventDefault();
        const formData = new FormData(e.currentTarget);
        const rawName = formData.get("name");
        const name = typeof rawName === "string" ? rawName.trim() : "";
        if (!name) return;
        setImportError(null);

        try {
            if (mode === "project") {
                await handleProjectRelease(name);
            } else if (mode === "file") {
                if (!(await handleFileRelease(name))) return;
            }
            closeNewReleaseModal();
        } catch (error) {
            if (error instanceof Error) setImportError(error.message);
            else setImportError("Failed to create or import release.");
        }
    };

    const handleExportRelease = async (release: Release) => {
        const snapshot = await exportRelease(release.id);
        const jsonStr = JSON.stringify(snapshot, null, 2);
        const blob = new Blob([jsonStr], { type: "application/json" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");

        const releaseDate = new Date(release.created_at);
        const formattedDate = releaseDate.toISOString().slice(0, 16).replace("T", "-");
        const safeName = (release.name || "version").replace(/\s+/g, "_");

        link.href = url;
        link.download = `${safeName}-${formattedDate}.json`;

        document.body.appendChild(link);
        link.click();
        link.remove();
        URL.revokeObjectURL(url);
    };

    const handleDeleteRelease = async (releaseId: string) => {
        try {
            await deleteRelease(releaseId);
            await refreshReleases();
        } catch (error: any) {
            alert(errorMessage(error, "Failed to delete this version."));
        }
    };

    const handleLoadRelease = async (releaseId: string) => {
        try {
            await restoreRelease(releaseId);
        } catch (error: any) {
            // 409: the project changed since its last version. Loading would
            // discard those changes, so ask before forcing it.
            if (error?.response?.status !== 409) {
                alert(errorMessage(error, "Failed to load this version."));
                return;
            }
            const discard = window.confirm(
                `${errorMessage(error, "The project has unsaved changes.")}\n\n` +
                "Load this version anyway and discard those changes?"
            );
            if (!discard) return;

            try {
                await restoreRelease(releaseId, true);
            } catch (forcedError: any) {
                alert(errorMessage(forcedError, "Failed to load this version."));
                return;
            }
        }
        // The project's systems and diagrams have changed, so refresh everything
        await queryClient.invalidateQueries();
    };

    if (isLoadingReleases) {
        return <p>Loading releases...</p>;
    }

    const isSubmitting = createRelease.isPending || importRelease.isPending;

    return (
        <>
            <table className="min-w-full bg-white text-left">
                <thead>
                    <tr>
                        <th className="py-2 px-4 border-b">Name</th>
                        <th className="py-2 px-4 border-b">Created at</th>
                        <th className="py-2 px-4 border-b"></th>
                    </tr>
                </thead>
                <tbody>
                    {isSuccessReleases && releases.length > 0 ? (
                        [...releases].reverse().map((release) => (
                            <tr key={release.id}>
                                <td className="py-2 px-4 border-b">{release.name}</td>
                                <td className="py-2 px-4 border-b">{release.created_at}</td>
                                <td className="py-2 px-4 border-b text-right">
                                    <div className="flex justify-end">
                                        <Dropdown>
                                            <MenuButton
                                                slots={{ root: IconButton }}
                                                slotProps={{ root: { variant: "plain", size: "sm" } }}
                                                aria-label={`Actions for ${release.name}`}
                                            >
                                                <MoreHorizontal size={18} />
                                            </MenuButton>
                                            <Menu placement="bottom-end">
                                                <MenuItem onClick={() => showReleaseNotes(release.release_notes)}>
                                                    Release notes
                                                </MenuItem>
                                                <MenuItem onClick={() => handleExportRelease(release)}>
                                                    Download
                                                </MenuItem>
                                                <MenuItem onClick={() => handleLoadRelease(release.id)}>
                                                    Load
                                                </MenuItem>
                                                <MenuItem
                                                    disabled={releases.length < 2}
                                                    onClick={() => openMergeModal(release)}
                                                >
                                                    Merge
                                                </MenuItem>
                                                <MenuItem color="danger" onClick={() => handleDeleteRelease(release.id)}>
                                                    Delete
                                                </MenuItem>
                                            </Menu>
                                        </Dropdown>
                                    </div>
                                </td>
                            </tr>
                        ))
                    ) : (
                        <tr>
                            <td colSpan={3} className="py-4 px-4 text-center">
                                No releases found
                            </td>
                        </tr>
                    )}
                </tbody>
            </table>

            <button
                className="flex flex-col gap-2 p-4 rounded-md bg-stone-100 hover:bg-stone-200 h-fill items-center justify-center"
                onClick={() => setShowNewReleaseModal(true)}
            >
                New version
            </button>

            <Modal open={showReleaseNotesModal} onClose={closeReleaseNotes}>
                <ModalDialog>
                    <ModalClose />
                    <div className="flex flex-col gap-2 p-2">
                        <h2 className="font-bold text-lg">Release Notes</h2>
                        {releaseNotesData && releaseNotesData.length > 0 ? (
                            releaseNotesData.map((note, index) => (
                                <p key={`${note}-${index}`}>
                                    {index + 1}. {note}
                                </p>
                            ))
                        ) : (
                            <p>No release notes available.</p>
                        )}
                    </div>
                </ModalDialog>
            </Modal>

            <Modal open={showNewReleaseModal} onClose={closeNewReleaseModal}>
                <ModalDialog>
                    <div className="flex w-full flex-row justify-between pb-1">
                        <div className="flex flex-col">
                            <h1 className="font-bold">New version</h1>
                            <h3 className="text-sm">
                                {mode === "project" && "Release the current project"}
                                {mode === "file" && "Import a release from file"}
                            </h3>
                        </div>
                        <ModalClose
                            sx={{
                                position: "relative",
                                top: 0,
                                right: 0,
                            }}
                        />
                    </div>

                    <div className="flex flex-row gap-2 pb-4">
                        <Button
                            type="button"
                            variant={mode === "project" ? "solid" : "outlined"}
                            onClick={() => {
                                setMode("project");
                                setImportError(null);
                            }}
                        >
                            From project
                        </Button>

                        <Button
                            type="button"
                            variant={mode === "file" ? "solid" : "outlined"}
                            onClick={() => {
                                setMode("file");
                                setImportError(null);
                            }}
                        >
                            From file
                        </Button>
                    </div>

                    <form
                        id="create-release"
                        className="flex min-w-96 flex-col space-y-8"
                        onSubmit={handleSubmit}
                    >
                        <FormControl required>
                            <FormLabel>Name:</FormLabel>
                            <Input name="name" placeholder="v0.0.1" required />
                        </FormControl>

                        {mode !== "file" && (
                            <FormControl>
                                <FormLabel>Version Notes:</FormLabel>

                                {releaseNotes.map((note, index) => (
                                    <div key={`${note}-${index}`} className="flex flex-row gap-4">
                                        <p>
                                            {index + 1}. {note}
                                        </p>
                                        <button
                                            type="button"
                                            onClick={() => handleDeleteReleaseNote(index)}
                                        >
                                            <X />
                                        </button>
                                    </div>
                                ))}

                                <div className="mt-2 flex flex-row gap-2">
                                    <Input
                                        placeholder="Write version note..."
                                        value={newNote}
                                        onChange={(e) => setNewNote(e.target.value)}
                                    />
                                    <Button
                                        type="button"
                                        variant="outlined"
                                        onClick={handleAddReleaseNote}
                                    >
                                        Add
                                    </Button>
                                </div>
                            </FormControl>
                        )}

                        {mode === "file" && (
                            <FormControl>
                                <FormLabel>Release JSON file</FormLabel>
                                <FileUpload
                                    accept="application/json,.json"
                                    file={releaseFileToImport}
                                    onFileChange={handleReleaseFileChange}
                                    label="Upload release file"
                                />
                            </FormControl>
                        )}

                        {importError && <p className="mt-2 text-sm text-red-500">{importError}</p>}
                    </form>

                    <Divider />

                    <div className="flex flex-row pt-1">
                        <Button form="create-release" type="submit" loading={isSubmitting}>
                            {mode === "file" ? "Import version" : "Create version"}
                        </Button>
                    </div>

                    <h3 className="text-sm text-red-500">
                        Warning: this will delete all prototypes of this system!
                    </h3>
                </ModalDialog>
            </Modal>

            <Modal open={!!mergeBase} onClose={closeMergeModal}>
                <ModalDialog>
                    <ModalClose />
                    <div className="flex min-w-96 flex-col gap-4 p-2">
                        <h2 className="font-bold text-lg">Merge {mergeBase?.name}</h2>

                        <FormControl required>
                            <FormLabel>Choose version to merge with</FormLabel>
                            <Select
                                placeholder="Select a version..."
                                value={mergeWithId}
                                onChange={(_, value) => setMergeWithId(value)}
                            >
                                {releases
                                    .filter((r) => r.id !== mergeBase?.id)
                                    .map((r) => (
                                        <Option key={r.id} value={r.id}>
                                            {r.name} ({new Date(r.created_at).toLocaleString()})
                                        </Option>
                                    ))}
                            </Select>
                        </FormControl>

                        <FormControl required>
                            <FormLabel>Name of the merged version</FormLabel>
                            <Input
                                placeholder="v0.0.2"
                                value={mergeName}
                                onChange={(e) => setMergeName(e.target.value)}
                            />
                        </FormControl>

                        <FormControl>
                            <FormLabel>Version notes</FormLabel>

                            {mergeNotes.map((note, index) => (
                                <div key={`${note}-${index}`} className="flex flex-row gap-4">
                                    <p>
                                        {index + 1}. {note}
                                    </p>
                                    <button
                                        type="button"
                                        onClick={() => setMergeNotes(mergeNotes.filter((_, i) => i !== index))}
                                    >
                                        <X />
                                    </button>
                                </div>
                            ))}

                            <div className="mt-2 flex flex-row gap-2">
                                <Input
                                    placeholder="Write version note..."
                                    value={mergeNewNote}
                                    onChange={(e) => setMergeNewNote(e.target.value)}
                                />
                                <Button
                                    type="button"
                                    variant="outlined"
                                    onClick={() => {
                                        if (!mergeNewNote.trim()) return;
                                        setMergeNotes([...mergeNotes, mergeNewNote.trim()]);
                                        setMergeNewNote("");
                                    }}
                                >
                                    Add
                                </Button>
                            </div>
                        </FormControl>

                        {mergeError && <p className="text-sm text-red-500">{mergeError}</p>}

                        <Button onClick={handleMerge} loading={isMerging}>
                            Continue
                        </Button>
                    </div>
                </ModalDialog>
            </Modal>
        </>
    );
};

export default ShowReleases;