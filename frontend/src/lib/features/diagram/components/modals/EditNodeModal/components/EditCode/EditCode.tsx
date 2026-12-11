import { partialUpdateNode } from "$diagram/mutations/diagram";
import { useDiagramStore } from "$diagram/stores";
import React, { useState } from "react";
import { Node } from "reactflow";
import { Button } from "@mui/joy";
import CodeEditorModal from "$lib/shared/components/Modals/CodeEditorModal";

type Props = {
    node: Node;
    attribute: string;
    classes: string[];
};

export const EditCode: React.FC<Props> = ({ node, attribute, classes }) => {
    const [isModalOpen, setIsModalOpen] = useState(false);
    const { diagram } = useDiagramStore();

    const handleOpenModal = () => setIsModalOpen(true);
    const handleCloseModal = () => setIsModalOpen(false);

    const handleSaveCode = (updatedCode: string) =>
        partialUpdateNode(diagram, node.id, {
            cls: {
                [attribute]: updatedCode,
            },
        });

    return (
        <div className="flex w-full flex-col gap-2 font-mono">
            <span className="w-full border-b border-solid border-gray-400 py-1 font-mono text-xs">
                Edit Code
            </span>
            <Button
                variant="outlined"
                color="primary"
                onClick={handleOpenModal}
                className="w-full"
            >
                Open Code Editor
            </Button>
            <CodeEditorModal
                open={isModalOpen}
                onClose={handleCloseModal}
                onSave={handleSaveCode}
                initialCode={node.data[attribute]}
                classes={classes}
            />
        </div>
    );
};

export default EditCode;
