import {
    Bot,
    BoxSelect,
    Clipboard,
    DownloadCloud,
    Image,
    Import,
    Plus,
} from "lucide-react";
import React from "react";
import { useReactFlow } from "reactflow";

import ContextMenu from "$diagram/components/context/ContextMenu/ContextMenu";
import { usePaneContextMenu } from "$diagram/stores/contextMenus";
import { useImportNodeModal, useNewNodeModal } from "$diagram/stores/modals";

const PaneContextMenu: React.FC = () => {
    const { x, y, close } = usePaneContextMenu();
    const newNodeModal = useNewNodeModal();
    const importNodeModal = useImportNodeModal();
    // Set position to cursor location when opening the modal
    const { screenToFlowPosition } = useReactFlow();
    const position = screenToFlowPosition({ x, y });

    return (
        <ContextMenu x={x} y={y}>
            <>
                <li>
                    <button
                        onClick={() => {
                            newNodeModal.open(position);
                            close();
                        }}
                    >
                        <span>New Node</span>
                        <Plus size={14} />
                    </button>
                </li>
                <li>
                    <button
                        onClick={() => {
                            importNodeModal.open(position);
                            close();
                        }}
                    >
                        <span>Import Node</span>
                        <Import size={14} />
                    </button>
                </li>
                <hr className="my-1" />
                <li>
                    <button disabled>
                        <span>Paste</span>
                        <Clipboard size={14} />
                    </button>
                </li>
                <hr className="my-1" />
                <li>
                    <button disabled>
                        <span>Copy Diagram as Image</span>
                        <Image size={14} />
                    </button>
                </li>
                <li>
                    <button disabled>
                        <span>Select All</span>
                        <BoxSelect size={14} />
                    </button>
                </li>
                <li>
                    <button disabled>
                        <span>Open Chatbot</span>
                        <Bot size={14} />
                    </button>
                </li>
                <li>
                    <button>
                        <span>Import Component</span>
                        <DownloadCloud size={14} />
                    </button>
                </li>
            </>
        </ContextMenu>
    );
};

export default PaneContextMenu;
