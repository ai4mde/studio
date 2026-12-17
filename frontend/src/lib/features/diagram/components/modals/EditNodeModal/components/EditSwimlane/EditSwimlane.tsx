import React, { useEffect, useState } from "react";
import { Node } from "reactflow";
import { Select, Option, Button, IconButton } from "@mui/joy";
import { ArrowDown, ArrowUp, TrashIcon } from "lucide-react";
import { deleteNode, partialUpdateNode } from "$diagram/mutations/diagram";
import { useDiagramStore } from "$diagram/stores";
import DeleteConfirmationModal from "$diagram/components/modals/DeleteConfirmationModal/DeleteConfirmationModal";
import styles from './editswimlane.module.css';

type Props = {
    node: Node;
}

type Swimlane = {
    nodeId: string;
    label: string;
    classifierId: string;
    actor?: { name?: string } | null;
};

export const EditSwimlane: React.FC<Props> = ({ node }) => {
    const [value, setValue] = useState<Swimlane[]>(node.data.swimlanes);
    const [savingOrder, setSavingOrder] = useState(false);
    const [orderError, setOrderError] = useState(false);
    useEffect(() => setValue(node.data.swimlanes), [node.data.swimlanes]);
    const { diagram, nodes, uniqueActors } = useDiagramStore();
    const [changingActor, setChangingActor] = useState(false);
    const [actorError, setActorError] = useState(false);
    const [selectedLaneId, setSelectedLaneId] = useState<string | null>(null);
    const [showPopup, setShowPopup] = useState(false);
    const [deletingLane, setDeletingLane] = useState(false);
    const [deleteError, setDeleteError] = useState(false);
    const selectedLane = value.find((lane) => lane.nodeId === selectedLaneId);
    const laneActions = selectedLane ? nodes.filter(({ data }) =>
        (data?.swimlane?.id ?? data?.swimlane) === selectedLane.classifierId,
    ) : [];

        // The lane's actor comes nested without its id, so match actors by name.
    // An actor already used by another lane can't be chosen again.
    const usedActorNames = value
        .filter((lane) => lane.nodeId !== selectedLaneId)
        .map((lane) => lane.actor?.name);
    const actorOptions = uniqueActors.filter((actor) => !usedActorNames.includes(actor.name));
    const currentActor = uniqueActors.find((actor) => actor.name === selectedLane?.actor?.name);

    const changeActor = async (actorClassifierId: string | null) => {
        if (!selectedLane || !actorClassifierId || changingActor) return;
        setChangingActor(true);
        setActorError(false);
        try {
            await partialUpdateNode(diagram, selectedLane.nodeId, {
                cls: { actor_id: actorClassifierId },
            });
        } catch {
            setActorError(true);
        } finally {
            setChangingActor(false);
        }
    };

    const handleConfirmDelete = async (deleteChildren: boolean) => {
        if (!selectedLane || deletingLane || savingOrder) return;
        setShowPopup(false);
        setDeletingLane(true);
        setDeleteError(false);

        try {
            for (const action of laneActions) {
                if (deleteChildren) {
                    await deleteNode(diagram, action.id);
                } else {
                    await partialUpdateNode(diagram, action.id, {
                        cls: { swimlane_id: null },
                        ...(action.parentNode === node.id && {
                            parent_id: null,
                            position: {
                                x: node.position.x + action.position.x,
                                y: node.position.y + action.position.y,
                            },
                        }),
                    });
                }
            }

            await deleteNode(diagram, selectedLane.nodeId);
            setValue((lanes) => lanes.filter((lane) => lane.nodeId !== selectedLane.nodeId));
            setSelectedLaneId(null);
            if (value.length === 1) {
                await deleteNode(diagram, node.id);
            }
        } catch {
            setDeleteError(true);
        } finally {
            setDeletingLane(false);
        }
    };

    const deleteSwimlane = () => {
        if (laneActions.length) {
            setShowPopup(true);
        } else {
            void handleConfirmDelete(false);
        }
    };

    const onDragStart = (event: React.DragEvent, laneId: string) => {
        event.dataTransfer.setData("application/x-swimlane", laneId);
        event.dataTransfer.effectAllowed = "move";
    };

    const onDragOver = (event) => {
        event.preventDefault();
    };

    const onDrop = (event: React.DragEvent, index: number) => {
        event.preventDefault();
        const laneId = event.dataTransfer.getData("application/x-swimlane");
        void moveLane(value.findIndex((lane) => lane.nodeId === laneId), index);
    };

    const moveLane = async (from: number, to: number) => {
        if (savingOrder || deletingLane || from < 0 || from === to || to < 0 || to >= value.length) return;
        const reorderedSwimlanes = [...value];
        const [removed] = reorderedSwimlanes.splice(from, 1);
        reorderedSwimlanes.splice(to, 0, removed);

        setValue(reorderedSwimlanes);

        setOrderError(false);
        setSavingOrder(true);
        try {
            await partialUpdateNode(diagram, node.id, {
                cls: { child_order: reorderedSwimlanes.map((lane) => lane.classifierId) },
            });
        } catch {
            setValue(value);
            setOrderError(true);
        } finally {
            setSavingOrder(false);
        }
    };

    return (
        <>
            <div className={styles.swimlaneOrder}>
                <span className={styles.swimlaneOrderTitle}>
                    Swimlane Order
                </span>
                <div>
                    {value.map((swimlane, index) => (
                        <div
                            key={swimlane.nodeId}
                            draggable={!savingOrder && !deletingLane}
                            onDragStart={(event) => onDragStart(event, swimlane.nodeId)}
                            onDragOver={onDragOver}
                            onDrop={(event) => onDrop(event, index)}
                            className={styles.swimlaneItem}
                        >
                            <span>{swimlane.label}</span>
                            <div className="flex gap-1">
                                <IconButton
                                    size="sm"
                                    aria-label={`Move ${swimlane.label} up`}
                                    disabled={savingOrder || deletingLane || index === 0}
                                    onClick={() => moveLane(index, index - 1)}
                                >
                                    <ArrowUp size={14} />
                                </IconButton>
                                <IconButton
                                    size="sm"
                                    aria-label={`Move ${swimlane.label} down`}
                                    disabled={savingOrder || deletingLane || index === value.length - 1}
                                    onClick={() => moveLane(index, index + 1)}
                                >
                                    <ArrowDown size={14} />
                                </IconButton>
                            </div>
                        </div>
                    ))}
                </div>
                {orderError && <p role="alert">Could not save swimlane order.</p>}
            </div>
            <div className="flex w-full flex-col gap-2 font-mono">
                <span className="w-full border-b border-solid border-gray-400 py-1 font-mono text-xs">
                    Select Swimlane
                </span>
                <Select
                    value={selectedLaneId}
                    disabled={deletingLane}
                    onChange={(_, newValue) => setSelectedLaneId(newValue)}
                    placeholder="Select Swimlane..."
                >
                    {value.map((swimlane) => (
                        <Option key={swimlane.nodeId} value={swimlane.nodeId}>
                            {swimlane.label}
                        </Option>
                    ))}
                </Select>
            </div>
            {selectedLane && (
                <>
                    <div className="flex w-full flex-col gap-2 font-mono">
                        <span className='w-full border-b border-solid border-gray-400 py-1 font-mono text-xs'>
                            Swimlane Actor
                        </span>
                        <Select
                            value={currentActor?.cls ?? null}
                            disabled={changingActor || deletingLane || savingOrder}
                            onChange={(_, newValue) => void changeActor(newValue)}
                            placeholder="Select actor..."
                        >
                            {actorOptions.map((actor) => (
                                <Option key={actor.cls} value={actor.cls}>
                                    {actor.name}
                                </Option>
                            ))}
                        </Select>
                        {actorError && <p role="alert">Could not change the actor.</p>}
                    </div>
                    <div className="flex w-full flex-col gap-2 font-mono">
                        <span className='w-full border-b border-solid border-gray-400 py-1 font-mono text-xs'>
                            Delete Swimlane
                        </span>
                        <div className="flex justify-start">
                            <Button
                                type='button'
                                color='danger'
                                onClick={deleteSwimlane}
                                disabled={savingOrder || deletingLane}
                                className="w-auto"
                            >
                                <TrashIcon />
                            </Button>
                        </div>
                    </div>
                </>
            )}
            {deleteError && <p role="alert">Could not complete swimlane deletion.</p>}
            {showPopup && (
                <DeleteConfirmationModal
                    text="Do you want to delete the action nodes linked to this swimlane as well?"
                    onConfirm={handleConfirmDelete}
                    onCancel={() => setShowPopup(false)}
                />
            )}
        </>
    )
}

export default EditSwimlane;
