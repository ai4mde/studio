import React, { useEffect, useState } from "react";
import { Modal, Button, Typography } from "@mui/joy";
import Editor from "@monaco-editor/react";

type CodeEditorModalProps = {
    open: boolean;
    onClose: () => void;
    onSave: (code: string) => void | Promise<void>;
    initialCode?: string | null;
    classes?: string[];
}

const CodeEditorModal: React.FC<CodeEditorModalProps> = ({ open, onClose, onSave, initialCode, classes }) => {
    const [draft, setDraft] = useState<string | null>(null);
    const [saving, setSaving] = useState(false);
    const [saveError, setSaveError] = useState(false);

    useEffect(() => {
        if (!open) {
            setDraft(null);
            setSaveError(false);
        }
    }, [open]);

    const accessors = new Set((classes ?? []).filter(Boolean).map(
        (name) => `${name.toLowerCase().replace(/[ -]/g, "_")}s`,
    ));
    const starterCode = [
        "def custom_code(active_process: ActiveProcess) -> None:",
        ...(accessors.size ? [
            "    # The following variables are Django QuerySet objects related to the active process",
            ...Array.from(accessors, (name) => `    ${name} = active_process.${name} # Do not change this line`),
        ] : []),
        "    pass",
    ].join("\n");
    const currentCode = draft ?? (initialCode || starterCode);

    const handleSave = async () => {
        setSaving(true);
        setSaveError(false);
        try {
            await onSave(currentCode);
            onClose();
        } catch {
            setSaveError(true);
        } finally {
            setSaving(false);
        }
    };

    return (
        <Modal open={open} onClose={saving ? undefined : onClose}>
            <div style={{ padding: "16px", backgroundColor: "white", borderRadius: "8px", width: "800px", height: "650px", margin: "auto" }}>
                <Typography level="h2" component="h2" style={{ marginBottom: "16px" }}>
                    Edit Code
                </Typography>
                <div style={{ height: "500px", marginBottom: "16px" }}>
                    <Editor
                        height="100%"
                        defaultLanguage="python"
                        value={currentCode}
                        onChange={(value) => setDraft(value ?? "")}
                        options={{
                            theme: "vs-light",
                            automaticLayout: true,
                            readOnly: saving,
                        }}
                    />
                </div>
                {saveError && <Typography role="alert" color="danger">Could not save code.</Typography>}
                <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <Button variant="plain" onClick={onClose} disabled={saving} style={{ marginRight: "8px" }}>
                        Cancel
                    </Button>
                    <Button variant="solid" onClick={handleSave} loading={saving}>
                        Save
                    </Button>
                </div>
            </div>
        </Modal>
    );
};

export default CodeEditorModal;
