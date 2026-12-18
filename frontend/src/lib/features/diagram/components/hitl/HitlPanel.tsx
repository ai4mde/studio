import { useSystemRevisions } from "$lib/features/ai/queries";
import { HitlRevision } from "$lib/features/ai/types";
import { runHitlOperation, useHitlOperation } from "$lib/features/ai/hitlOperation";
import { chatbotOpenAtom } from "$lib/features/chatbot/atoms";
import { useDiagram } from "$lib/features/diagram/queries/diagram";
import {
    useEditorPersistence,
    waitForEditorPersistence,
} from "$lib/features/diagram/editorPersistence";
import { generatorPost } from "$lib/features/ai/generatorAuth";
import { restoreAfterEditorSaves } from "$lib/features/diagram/components/hitl/restoreSafety";
import { queryClient } from "$shared/hooks/queryClient";
import {
    Accordion,
    AccordionDetails,
    AccordionGroup,
    AccordionSummary,
    Alert,
    Button,
    Card,
    Chip,
    CircularProgress,
    Divider,
    LinearProgress,
    Modal,
    ModalClose,
    ModalDialog,
    Textarea,
} from "@mui/joy";
import { useMutation } from "@tanstack/react-query";
import { isAxiosError } from "axios";
import { toPng } from "html-to-image";
import { useAtom } from "jotai";
import { Bot, History, RefreshCw, RotateCcw, ScanSearch } from "lucide-react";
import React, { useEffect, useMemo, useState } from "react";

type Props = {
    diagramId: string;
};

type ErrorDetectionResponse = {
    response: string;
    revision_id: string;
};

type DetectionIssue = {
    issue: string;
    explanation: string;
    instruction: string;
};

const parseDetectionIssues = (response: string): DetectionIssue[] | null => {
    const issues: DetectionIssue[] = [];
    let current: Partial<DetectionIssue> = {};
    let section: keyof DetectionIssue | null = null;
    const complete = () => current.issue?.trim() && current.explanation?.trim() && current.instruction?.trim();

    for (const line of response.split(/\r?\n/)) {
        if (!line.trim() || /^\s*\d+[.)]\s*$/.test(line)) continue;
        const heading = line.match(/^\s*(?:\d+[.)]\s*)?(?:\*\*)?(Issue|Explanation|Suggested refinement instruction)(?:\*\*)?:(?:\*\*)?\s*(.*)$/i);
        if (heading) {
            const nextSection = heading[1].toLowerCase() === "suggested refinement instruction"
                ? "instruction" : heading[1].toLowerCase() as "issue" | "explanation";
            if (nextSection === "issue") {
                if (section) {
                    if (!complete()) return null;
                    issues.push(current as DetectionIssue);
                }
                current = {};
            } else if (nextSection === "explanation" ? !current.issue || current.explanation : !current.explanation || current.instruction) {
                return null;
            }
            section = nextSection;
            current[section] = heading[2].trim();
        } else {
            if (!section) return null;
            current[section] = [current[section], line.trim()].filter(Boolean).join("\n");
        }
    }
    if (!complete()) return null;
    issues.push(current as DetectionIssue);
    return issues;
};

const revisionOriginLabel: Record<string, string> = {
    baseline: "Baseline",
    human_sync: "Human Sync",
    ai_refinement: "AI Refinement",
};

const formatTimestamp = (value?: string | null) => {
    if (!value) {
        return "Unknown time";
    }
    return new Date(value).toLocaleString();
};

const candidateMeta = (revision: HitlRevision) => {
    if (
        revision.candidate_index === null ||
        revision.candidate_index === undefined ||
        revision.candidate_count === null ||
        revision.candidate_count === undefined
    ) {
        return null;
    }
    return `Candidate ${revision.candidate_index} of ${revision.candidate_count}`;
};

const captureDiagramPng = async (nodeCount: number, edgeCount: number): Promise<string> => {
    const flow = document.querySelector<HTMLElement>(".react-flow");
    const exportRoot = flow?.parentElement;
    const fitView = flow?.querySelector<HTMLButtonElement>(".react-flow__controls-fitview");
    if (!flow || !exportRoot || !fitView) {
        throw new Error("Diagram capture: The diagram is not ready. Reopen it and try again.");
    }
    // Fit changes only the browser viewport; it does not save or alter graph data.
    fitView.click();
    await new Promise((resolve) => setTimeout(resolve, 250));

    const nodes = Array.from(flow.querySelectorAll<HTMLElement>(".react-flow__node"));
    const edges = Array.from(flow.querySelectorAll<SVGElement>(".react-flow__edge"));
    if (nodes.length !== nodeCount || edges.length !== edgeCount || nodes.length === 0) {
        throw new Error("Diagram capture: The diagram has not finished rendering. Try again.");
    }
    const area = flow.getBoundingClientRect();
    const visible = (element: Element) => {
        const rect = element.getBoundingClientRect();
        return rect.left >= area.left - 2 && rect.top >= area.top - 2 &&
            rect.right <= area.right + 2 && rect.bottom <= area.bottom + 2;
    };
    if (!nodes.every((node) => {
        const rect = node.getBoundingClientRect();
        return rect.width > 0 && rect.height > 0 && visible(node);
    }) || !edges.every(visible)) {
        throw new Error("Diagram capture: Fit the complete diagram into view, then try again.");
    }
    const contentNodes = nodes.filter((node) =>
        !node.classList.contains("react-flow__node-swimlanegroup") &&
        !node.classList.contains("react-flow__node-system_boundary")
    );
    if (contentNodes.some((node, index) => contentNodes.slice(index + 1).some((other) => {
        const a = node.getBoundingClientRect();
        const b = other.getBoundingClientRect();
        return Math.min(a.right, b.right) - Math.max(a.left, b.left) > 4 &&
            Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 4;
    }))) {
        throw new Error("Diagram capture: Some activities overlap. Adjust the layout and try again.");
    }
    try {
        return await toPng(exportRoot, {
            backgroundColor: "#ffffff",
            filter: (node) => !(node instanceof Element && (
                node.classList.contains("react-flow__minimap") ||
                node.classList.contains("react-flow__controls") ||
                node.classList.contains("react-flow__background")
            )),
        });
    } catch {
        throw new Error("Diagram capture: Could not export the PNG. Try again.");
    }
};

export const HitlPanel: React.FC<Props> = ({ diagramId }) => {
    const [, setChatbotOpen] = useAtom(chatbotOpenAtom);
    const { data: diagramData, isSuccess: hasDiagramData } = useDiagram(diagramId);
    const systemId = diagramData?.system_id;
    const revisions = useSystemRevisions(systemId);
    const [feedback, setFeedback] = useState<{
        tone: "success" | "danger";
        message: string;
    } | null>(null);
    const [revisionToRestore, setRevisionToRestore] = useState<HitlRevision | null>(null);
    const [detectionResult, setDetectionResult] = useState<ErrorDetectionResponse | null>(null);
    const [detectionError, setDetectionError] = useState<string | null>(null);
    const [copyFeedback, setCopyFeedback] = useState<{ index: number; message: string } | null>(null);
    const activeOperation = useHitlOperation((state) => state.activeOperation);
    const pendingEditorSaves = useEditorPersistence(
        (state) => state.pendingByDiagram[diagramId] ?? 0,
    );
    const editorSaveFailures = useEditorPersistence((state) => state.failures);
    const hasEditorSaveFailure = Object.values(editorSaveFailures).some(
        (failure) => failure.diagramId === diagramId,
    );
    const revisionOperationPending = activeOperation !== null;

    const currentRevision = useMemo(
        () => revisions.data?.revisions.find((revision) => revision.is_current) ?? null,
        [revisions.data],
    );
    const detectionIssues = detectionResult ? parseDetectionIssues(detectionResult.response) : null;

    const copyInstruction = async (instruction: string, index: number) => {
        try {
            await navigator.clipboard.writeText(instruction);
            setCopyFeedback({ index, message: "Instruction copied." });
        } catch {
            setCopyFeedback({ index, message: "Could not copy. Select the instruction text to copy it manually." });
        }
    };

    useEffect(() => {
        if (
            pendingEditorSaves > 0 ||
            activeOperation === "refinement" ||
            (detectionResult && detectionResult.revision_id !== revisions.data?.current_revision_id)
        ) {
            setDetectionResult(null);
        }
    }, [activeOperation, detectionResult, pendingEditorSaves, revisions.data?.current_revision_id]);

    const detectionMutation = useMutation({
        mutationFn: async () => {
            return runHitlOperation("detect", async () => {
                await waitForEditorPersistence(diagramId);
                if (!currentRevision?.revision_id) {
                    throw new Error("Diagram capture: Sync the current model before detecting errors.");
                }
                const image_data_url = await captureDiagramPng(
                    diagramData?.nodes?.length ?? 0,
                    diagramData?.edges?.length ?? 0,
                );
                const result = await generatorPost<ErrorDetectionResponse>("/v1/detect-errors", {
                    system_id: systemId,
                    revision_id: currentRevision.revision_id,
                    diagram_id: diagramId,
                    image_data_url,
                });
                return result.data;
            });
        },
        onSuccess: (result) => {
            setDetectionResult(result);
            setDetectionError(null);
            setCopyFeedback(null);
        },
        onError: (error) => {
            setDetectionResult(null);
            setDetectionError(
                error instanceof Error && error.message.startsWith("Diagram capture:")
                    ? error.message.replace("Diagram capture: ", "")
                    : isAxiosError(error) && error.response?.status === 409
                    ? String(error.response.data?.detail ?? "The model changed. Sync with AI, then detect errors again.")
                    : Object.values(useEditorPersistence.getState().failures).some(
                        (failure) => failure.diagramId === diagramId,
                    )
                    ? "A recent editor change was not saved. Retry it before detecting errors."
                    : "Error detection failed. Please try again.",
            );
        },
    });

    const syncMutation = useMutation({
        mutationFn: async () => {
            setDetectionResult(null);
            await runHitlOperation("sync", async () => {
                await waitForEditorPersistence(diagramId);
                await generatorPost("/v1/synchronize-human-edit", {
                    system_id: systemId,
                });
            });
        },
        onSuccess: async () => {
            setFeedback({
                tone: "success",
                message: "Manual changes synced successfully.",
            });
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["diagram", diagramId] }),
                queryClient.invalidateQueries({
                    queryKey: ["system-revisions", systemId],
                }),
                queryClient.invalidateQueries({ queryKey: ["system", `${systemId}`] }),
            ]);
        },
        onError: (error) => {
            const unsupportedGuard = isAxiosError(error) &&
                error.response?.status === 422 &&
                error.response.data?.issues?.some(
                    (issue: { code?: string }) => issue.code === "unsupported_flow_guard",
                );
            setFeedback({
                tone: "danger",
                message: unsupportedGuard
                    ? "Sync cannot preserve this Flow guard with the current Generator. Your saved edit remains intact."
                    : hasEditorSaveFailure
                    ? "A recent editor change was not saved. Retry that edit before syncing with AI."
                    : "We could not sync the current manual changes. Please review the diagram and try again.",
            });
        },
    });

    const restoreMutation = useMutation({
        mutationFn: async (revisionId: string) => {
            setDetectionResult(null);
            await runHitlOperation("restore", async () => {
                await restoreAfterEditorSaves(diagramId, systemId, revisionId);
            });
        },
        onSuccess: async () => {
            setRevisionToRestore(null);
            setFeedback({
                tone: "success",
                message: "Revision restored successfully.",
            });
            await Promise.all([
                queryClient.invalidateQueries({ queryKey: ["diagram", diagramId] }),
                queryClient.invalidateQueries({
                    queryKey: ["system-revisions", systemId],
                }),
                queryClient.invalidateQueries({ queryKey: ["system", `${systemId}`] }),
            ]);
        },
        onError: () => {
            setFeedback({
                tone: "danger",
                message: Object.values(useEditorPersistence.getState().failures).some(
                        (failure) => failure.diagramId === diagramId,
                    )
                    ? "A recent editor change was not saved. Retry that edit before restoring."
                    : "We could not restore that revision. Please try again.",
            });
        },
    });

    if (!hasDiagramData) {
        return (
            <aside className="h-full w-[22rem] border-l border-stone-200 bg-white">
                <LinearProgress />
            </aside>
        );
    }

    return (
        <>
            <aside className="h-full w-[22rem] shrink-0 overflow-x-hidden overflow-y-auto border-l border-stone-200 bg-white p-3">
                <div className="min-w-0 flex flex-col gap-3">
                    <Card>
                        <div className="min-w-0 flex flex-col gap-3">
                            <div className="flex min-w-0 items-start justify-between gap-2">
                                <div className="min-w-0 flex-1">
                                    <div className="text-sm font-semibold text-stone-500">
                                        HITL Controls
                                    </div>
                                    <div className="break-words text-lg font-semibold">
                                        {diagramData?.name ?? "Activity Diagram"}
                                    </div>
                                </div>
                                {currentRevision ? (
                                    <Chip
                                        className="shrink-0"
                                        size="sm"
                                        color="primary"
                                        variant="soft"
                                    >
                                        Revision {currentRevision.revision_index}
                                    </Chip>
                                ) : null}
                            </div>
                            <div className="flex flex-col gap-2">
                                <Button
                                    className="w-full"
                                    color="primary"
                                    onClick={() => syncMutation.mutate()}
                                    disabled={
                                        !systemId ||
                                        revisionOperationPending ||
                                        pendingEditorSaves > 0 ||
                                        hasEditorSaveFailure
                                    }
                                >
                                    {activeOperation === "sync" ? (
                                        <CircularProgress size="sm" />
                                    ) : (
                                        <>
                                            <RefreshCw size={16} />
                                            <span className="pl-2">Sync with AI</span>
                                        </>
                                    )}
                                </Button>
                                <Button
                                    className="w-full"
                                    variant="outlined"
                                    color="neutral"
                                    onClick={() => setChatbotOpen(true)}
                                    disabled={revisionOperationPending}
                                >
                                    <Bot size={16} />
                                    <span className="pl-2">Open AI Refinement</span>
                                </Button>
                                <Button
                                    className="w-full"
                                    variant="outlined"
                                    color="neutral"
                                    onClick={() => {
                                        setDetectionResult(null);
                                        setDetectionError(null);
                                        detectionMutation.mutate();
                                    }}
                                    disabled={
                                        !systemId ||
                                        !currentRevision ||
                                        revisionOperationPending ||
                                        pendingEditorSaves > 0 ||
                                        hasEditorSaveFailure
                                    }
                                >
                                    {activeOperation === "detect" ? (
                                        <CircularProgress size="sm" />
                                    ) : (
                                        <>
                                            <ScanSearch size={16} />
                                            <span className="pl-2">Detect Errors</span>
                                        </>
                                    )}
                                </Button>
                            </div>
                            <div className="text-sm text-stone-600">
                                Use each editor's own save action when it appears. Once your
                                process edits are saved, use Sync with AI before refinement.
                                Layout-only changes do not need to be synced.
                            </div>
                            {pendingEditorSaves > 0 ? (
                                <Alert color="neutral" variant="soft">
                                    Saving the latest editor changes…
                                </Alert>
                            ) : null}
                            {hasEditorSaveFailure ? (
                                <Alert color="danger" variant="soft">
                                    A recent editor change was not saved. Retry that edit
                                    before syncing with AI.
                                </Alert>
                            ) : null}
                            {currentRevision ? (
                                <div className="text-sm text-stone-600">
                                    Current revision:{" "}
                                    {revisionOriginLabel[currentRevision.revision_origin] ??
                                        currentRevision.revision_origin}
                                </div>
                            ) : null}
                            {feedback ? (
                                <Alert color={feedback.tone} variant="soft">
                                    {feedback.message}
                                </Alert>
                            ) : null}
                            {detectionError ? (
                                <Alert color="danger" variant="soft">{detectionError}</Alert>
                            ) : null}
                            {detectionResult ? (
                                <div className="min-w-0 rounded-md border border-stone-200 p-3">
                                    <div className="text-sm font-semibold">Error Agent suggestions</div>
                                    <div className="break-all text-xs text-stone-500">
                                        Analyzed revision: {detectionResult.revision_id}
                                    </div>
                                    {detectionIssues ? (
                                        <div className="mt-2 flex max-h-80 flex-col gap-3 overflow-y-auto">
                                            {detectionIssues.map((finding, index) => (
                                                <div key={index} className="min-w-0 rounded-md border border-stone-200 p-3 text-sm">
                                                    <div className="font-semibold">Issue</div>
                                                    <div className="whitespace-pre-wrap break-words text-stone-700">{finding.issue}</div>
                                                    <div className="mt-2 font-semibold">Explanation</div>
                                                    <div className="whitespace-pre-wrap break-words text-stone-700">{finding.explanation}</div>
                                                    <div className="mt-2 font-semibold">Suggested refinement instruction</div>
                                                    <Textarea className="mt-1" value={finding.instruction} minRows={2} readOnly />
                                                    <Button className="mt-2" size="sm" variant="outlined" onClick={() => void copyInstruction(finding.instruction, index)}>
                                                        Copy instruction
                                                    </Button>
                                                    {copyFeedback?.index === index ? (
                                                        <div className="mt-1 text-xs text-stone-600">{copyFeedback.message}</div>
                                                    ) : null}
                                                </div>
                                            ))}
                                        </div>
                                    ) : (
                                        <div className="mt-2 max-h-80 overflow-y-auto whitespace-pre-wrap break-words text-sm text-stone-700">
                                            {detectionResult.response}
                                        </div>
                                    )}
                                    <div className="mt-2 text-xs text-stone-600">
                                        Review the advice, then copy any suggested instruction into AI Refinement. You can edit it or ignore it.
                                    </div>
                                </div>
                            ) : null}
                        </div>
                    </Card>

                    <Card>
                        <AccordionGroup disableDivider>
                            <Accordion>
                                <AccordionSummary>Original Process Text</AccordionSummary>
                                <AccordionDetails>
                                    <div className="max-h-80 overflow-y-auto whitespace-pre-wrap break-words text-sm text-stone-700">
                                        {revisions.data?.process_text?.trim() ||
                                            "Original process text is unavailable."}
                                    </div>
                                </AccordionDetails>
                            </Accordion>
                        </AccordionGroup>
                    </Card>

                    <Card>
                        <div className="min-w-0 flex flex-col gap-3">
                            <div className="flex items-center gap-2">
                                <History size={16} />
                                <div className="text-lg font-semibold">Revision History</div>
                            </div>
                            <Divider />
                            {revisions.isLoading ? (
                                <CircularProgress />
                            ) : revisions.isError ? (
                                <Alert color="danger" variant="soft">
                                    We could not load revision history right now.
                                </Alert>
                            ) : (
                                <div className="flex flex-col gap-3">
                                    {(revisions.data?.revisions ?? [])
                                        .slice()
                                        .sort((a, b) => b.revision_index - a.revision_index)
                                        .map((revision) => (
                                            <div
                                                key={revision.revision_id}
                                                className="min-w-0 rounded-md border border-stone-200 p-3"
                                            >
                                                <div className="flex min-w-0 items-start justify-between gap-2">
                                                    <div className="flex min-w-0 flex-1 flex-col gap-1">
                                                        <div className="break-words font-semibold">
                                                            Revision {revision.revision_index}{" "}
                                                            {"\u2014"}{" "}
                                                            {revisionOriginLabel[
                                                                revision.revision_origin
                                                            ] ?? revision.revision_origin}
                                                        </div>
                                                        <div className="break-words text-xs text-stone-500">
                                                            {formatTimestamp(revision.created_at)}
                                                        </div>
                                                        {revision.refinement_instruction ? (
                                                            <div className="break-words text-sm text-stone-700">
                                                                "{revision.refinement_instruction}"
                                                            </div>
                                                        ) : null}
                                                        {candidateMeta(revision) ? (
                                                            <div className="text-xs text-stone-500">
                                                                {candidateMeta(revision)}
                                                            </div>
                                                        ) : null}
                                                    </div>
                                                    {revision.is_current ? (
                                                        <Chip
                                                            className="shrink-0"
                                                            size="sm"
                                                            color="success"
                                                            variant="soft"
                                                        >
                                                            Current
                                                        </Chip>
                                                    ) : (
                                                        <Button
                                                            className="shrink-0"
                                                            size="sm"
                                                            variant="outlined"
                                                            color="neutral"
                                                            onClick={() =>
                                                                setRevisionToRestore(revision)
                                                            }
                                                            disabled={revisionOperationPending}
                                                        >
                                                            <RotateCcw size={14} />
                                                            <span className="pl-2">Restore</span>
                                                        </Button>
                                                    )}
                                                </div>
                                            </div>
                                        ))}
                                </div>
                            )}
                        </div>
                    </Card>
                </div>
            </aside>

            <Modal
                open={Boolean(revisionToRestore)}
                onClose={() => {
                    if (activeOperation !== "restore") {
                        setRevisionToRestore(null);
                    }
                }}
            >
                <ModalDialog>
                    <div className="flex w-full flex-row justify-between gap-2">
                        <div className="flex flex-col">
                            <h2 className="font-semibold">
                                Restore Revision {revisionToRestore?.revision_index}?
                            </h2>
                            <p className="text-sm text-stone-600">
                                The current diagram will be replaced by the selected
                                revision.
                            </p>
                        </div>
                        <ModalClose
                            disabled={activeOperation === "restore"}
                            sx={{
                                position: "relative",
                                top: 0,
                                right: 0,
                            }}
                        />
                    </div>
                    <Divider />
                    <div className="flex flex-row gap-3">
                        <Button
                            variant="outlined"
                            color="neutral"
                            onClick={() => setRevisionToRestore(null)}
                            disabled={activeOperation === "restore"}
                        >
                            Cancel
                        </Button>
                        <Button
                            color="primary"
                            onClick={() =>
                                revisionToRestore &&
                                restoreMutation.mutate(revisionToRestore.revision_id)
                            }
                            disabled={
                                revisionOperationPending ||
                                pendingEditorSaves > 0 ||
                                hasEditorSaveFailure
                            }
                        >
                            {activeOperation === "restore" ? (
                                <CircularProgress size="sm" />
                            ) : (
                                "Restore"
                            )}
                        </Button>
                    </div>
                </ModalDialog>
            </Modal>
        </>
    );
};

export default HitlPanel;
