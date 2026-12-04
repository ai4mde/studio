import ContextMenu from "$diagram/components/context/ContextMenu/ContextMenu";
import { startManualConnect } from "$diagram/events";
import { deleteNode, partialUpdateNode } from "$diagram/mutations/diagram";
import { getClassifierUsage } from "$diagram/queries/usage";
import { useDiagramStore } from "$diagram/stores";
import { useNodeContextMenu } from "$diagram/stores/contextMenus";
import { useEditNodeModal, useConfirmDeleteClassifierModal } from "$diagram/stores/modals";
import { Copy, Edit, GitBranchPlus, Trash, UploadCloud, PlusCircle, MinusCircle } from "lucide-react";
import React, { MouseEventHandler, useState, useRef, useEffect } from "react";
import { useStoreApi } from "reactflow";
import DeleteConfirmationModal from "$diagram/components/modals/DeleteConfirmationModal/DeleteConfirmationModal";

const NodeContextMenu: React.FC = () => {
    const { x, y, node, close } = useNodeContextMenu();
    const { diagram, type, nodes, relatedDiagrams, systemId, systemName, uniqueActors } = useDiagramStore();
    const { setState, getState } = useStoreApi();

    const [canRemove, setCanRemove] = useState(true);
    const [checkingUsage, setCheckingUsage] = useState(false);

    const confirmDeleteClassifierModal = useConfirmDeleteClassifierModal();
    const editNode = useEditNodeModal();

    const swimlaneButtonRef = useRef<HTMLLIElement>(null);
    const [showSwimlanes, setShowSwimlanes] = useState(false);
    const [showDeleteModal, setShowDeleteModal] = useState(false);
    const swimlaneGroup = nodes.filter((n) => n.data.type === 'swimlanegroup')[0];
    const systemBoundary = nodes.filter((n) => n.data.type === 'system_boundary')[0];

    useEffect(() => {
        let cancelled = false;

        const run = async () => {
            if (!node || !systemId) return;
            setCheckingUsage(true);

            try {
                const usages = await getClassifierUsage(
                    systemId,
                    systemName,
                    diagram,
                    node.data.classifierId,
                );
                const allowRemove = usages.length > 0;
                if (!cancelled) setCanRemove(allowRemove);
            } catch {
                if (!cancelled) setCanRemove(true);
            } finally {
                if (!cancelled) setCheckingUsage(false);
            }
        };

        run();
        return () => {
            cancelled = true;
        };
    }, [node?.id, diagram, systemId]);


    const onEdit = () => {
        node && editNode.open(node.id);
        close();
    };

    const onRemove = async () => {
        if (node) {
            await deleteNode(diagram, node.id);
            close();
        }
    };

    const onDeleteCompletely = async () => {
        if (node) {
            const usages = await getClassifierUsage(
                systemId,
                systemName,
                diagram,
                node.data.classifierId,
            );
            confirmDeleteClassifierModal.open({
                nodeId: node.id,
                classifierName: node.data.name ?? "(unknown)",
                usages,
            });

            close();
        }
    };

    const onDelete = async (force: boolean = false) => {
        if (!node) {
            close();
            return;
        }

        // If an actor is deleted, we need to check if it is associated with any action nodes
        if (node.data.type === 'actor' && !force) {
            const relatedActionNodes = relatedDiagrams
                .filter((d) => d.type === 'activity')
                .flatMap((d) => d.nodes)
                .filter((n) => n?.actorNode === node.id);
            if (relatedActionNodes.length > 0) {
                setShowDeleteModal(true);
                return;
            }
        }
        await deleteNode(diagram, node.id);
        close();
    };

    const confirmDelete = async (confirm: boolean) => {
        await onDelete(true);
        setShowDeleteModal(false);
        close();
    }

    const cancelDelete = () => {
        setShowDeleteModal(false);
    }


    const onConnect: MouseEventHandler<HTMLButtonElement> = (e) => {
        node && startManualConnect(e, node, getState, setState);
        close();
    };

    const handleMouseEnter = () => {
        setShowSwimlanes(true);
    }

    const handleMouseLeave = () => {
        setShowSwimlanes(false);
    }

    const updateParenting = (
        nodeId: string,
        opts: {
            remove: boolean;
            parentId: string | null;
            clsPatch: Record<string, any>;
            nodePatch?: Record<string, any>;
        }
    ) => {
        const currentNode = nodes.find((n) => n.id === nodeId)
        if (!currentNode) return;

        let newPosition = currentNode.position;

        if (opts.parentId) {
            const parentNode = nodes.find((n) => n.id === opts.parentId);
            if (parentNode) {
                newPosition = opts.remove
                    ? {
                        x: currentNode.position.x + parentNode.position.x,
                        y: currentNode.position.y + parentNode.position.y,
                    }
                    : {
                        x: currentNode.position.x - parentNode.position.x,
                        y: currentNode.position.y - parentNode.position.y,
                    };
            }
        }

        partialUpdateNode(diagram, nodeId, {
            ...opts.nodePatch,
            cls: opts.clsPatch,
            data: {
                position: newPosition,
            },
        });
        close();
    }

    // An action's swimlane comes back nested ({ id, actor, ... }), or as a plain id
    const laneIdOf = (swimlane: any) =>
        typeof swimlane === "object" ? swimlane?.id ?? null : swimlane ?? null;

    const addToSwimlane = (nodeId: string, laneClassifierId: string) => {
        const currentNode = nodes.find((n) => n.id === nodeId);
        const remove = laneIdOf(currentNode?.data.swimlane) === laneClassifierId;

        updateParenting(nodeId, {
            remove,
            parentId: swimlaneGroup?.id ?? null,
            clsPatch: { swimlane_id: remove ? null : laneClassifierId },
            nodePatch: { parent_id: remove ? null : swimlaneGroup?.id ?? null },
        });
    };

    const addToParentNode = (nodeId: string, remove: boolean, parentNodeId: string) => {
        const parentNode = nodes.find((n) => n.id === parentNodeId);
        updateParenting(nodeId, {
            remove,
            parentId: parentNodeId,
            // Metadata: the actor or use case belongs to the boundary's classifier
            clsPatch: { boundary_id: remove ? null : parentNode?.data.classifierId ?? null },
            // Visual: the node is drawn inside the boundary's node
            nodePatch: { parent_id: remove ? null : parentNodeId },
        });
    };

    return (
        <>
            <ContextMenu x={x} y={y}>
                <>
                    <li>
                        <button onClick={onEdit}>
                            <span>Edit</span>
                            <Edit size={14} />
                        </button>
                    </li>
                    <hr className="my-1" />
                    {node.data.type !== 'swimlanegroup' && type == 'classes' && (
                        <>
                            <li>
                                <button
                                    onClick={onRemove}
                                    disabled={!canRemove || checkingUsage}
                                >
                                    <span>Remove from Diagram</span>
                                    <Trash size={14} />
                                </button>
                            </li>
                            <li>
                                <button onClick={onDeleteCompletely}>
                                    <span>Delete Completely</span>
                                    <Trash size={14} />
                                </button>
                            </li>
                        </>
                    )}
                    {node.data.type !== 'swimlanegroup' && type !== 'classes' && (
                        <li>
                            <button onClick={() => onDelete()}>
                                <span>Delete</span>
                                <Trash size={14} />
                            </button>
                        </li>
                    )}
                    <li>
                        <button disabled>
                            <span>Copy</span>
                            <Copy size={14} />
                        </button>
                    </li>
                    <hr className="my-1" />
                    <li>
                        <button onClick={onConnect}>
                            <span>Connect</span>
                            <GitBranchPlus size={14} />
                        </button>
                    </li>
                    {['action', 'control', 'object'].includes(node.data.type) && (
                        <li
                            ref={swimlaneButtonRef}
                            onMouseEnter={handleMouseEnter}
                            onMouseLeave={handleMouseLeave}
                            style={{ position: 'relative' }}
                        >
                            <button>
                                <span>Add to swimlane</span>
                                <MinusCircle size={14} />
                            </button>
                            {showSwimlanes && swimlaneButtonRef.current && (
                                <ContextMenu
                                    x={swimlaneButtonRef.current.getBoundingClientRect().right}
                                    y={swimlaneButtonRef.current.getBoundingClientRect().top}
                                >
                                    <>
                                        {swimlaneGroup?.data.swimlanes.map((swimlane, index) => (
                                            <li key={swimlane.nodeId ?? index}>
                                                <button
                                                    onClick={() => addToSwimlane(node.id, swimlane.classifierId)}
                                                    className={laneIdOf(node?.data.swimlane) === swimlane.classifierId ? 'bg-blue-600 text-gray-50' : ''}
                                                >
                                                    <span>
                                                        {(typeof swimlane.actor === "object" ? swimlane.actor?.name : undefined) ??
                                                            uniqueActors.find((a) => a.cls === swimlane.actor)?.name ??
                                                            "Unknown actor"}
                                                    </span>
                                                </button>
                                            </li>
                                        ))}
                                    </>
                                </ContextMenu>
                            )}
                        </li>
                    )}
                    {['usecase', 'actor'].includes(node.data.type) && systemBoundary && (
                        <li>
                            <button onClick={() => addToParentNode(
                                node.id,
                                node.parentNode ? true : false,
                                systemBoundary ? systemBoundary.id : ''
                            )}
                            >
                                <span>
                                    {node.parentNode ? 'Remove from System' : 'Add to System'}
                                </span>
                                {node.parentNode ? <MinusCircle size={14} /> : <PlusCircle size={14} />}
                            </button>
                        </li>
                    )}
                    <hr className="my-1" />
                    <li>
                        <button>
                            <span>Upload as Component</span>
                            <UploadCloud size={14} />
                        </button>
                    </li>
                </>
            </ContextMenu>
            {showDeleteModal && (
                <DeleteConfirmationModal
                    text="This actor is associated with a one or more action nodes. Deleting this actor will delete this association. Do you wish to continue?"
                    showNoButton={false}
                    onConfirm={confirmDelete}
                    onCancel={cancelDelete}
                />
            )}
        </>
    );
};

export default NodeContextMenu;
