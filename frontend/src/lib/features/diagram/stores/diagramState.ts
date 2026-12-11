import type { Node } from "reactflow";
import { create } from "zustand";
import { applyNodeChanges } from "$diagram/events/node";
import { DiagramState, RelatedNode } from "../types/diagramState";
import { classifierDataFromApi, classifierTypeFromApi, controlFlowFromApi, multiplicityFromApi } from "../mutations/fields";

export const useDiagramStore = create<DiagramState>((set) => ({
    nodes: [],
    edges: [],
    relatedDiagrams: [],
    uniqueActors: [],
    diagram: "",
    lock: true,
    connecting: false,

    type: "",
    setType: (val) => set(() => ({ type: val })),

    project: "",
    setProject: (val) => set(() => ({ project: val })),

    systemId: "",
    systemName: "",
    system: "",
    setSystem: (id, name = "") => set(() => ({ systemId: id, systemName: name, system: id })),

    refreshLock: () => set(() => ({})),
    requestLock: () => set(() => ({ lock: true })),
    releaseLock: () => set(() => ({ lock: false })),
    setDiagramID: (val) => set(() => ({ diagram: val })),
    setConnecting: (val) => set(() => ({ connecting: val })),
    setNodes: (nodes) => set(() => ({ nodes: nodes })),
    setEdges: (edges) => set(() => ({ edges: edges })),
    setRelatedDiagrams: (relatedDiagrams) => set(() => ({ relatedDiagrams: relatedDiagrams })),
    onNodesChange: (changes) =>
        set((state) => ({
            nodes: applyNodeChanges(changes, state.nodes, state.diagram),
        })),
    onEdgesChange: () =>
        set(() => ({
            // edges: [], // applyEdgeChanges(changes, state.edges, state.diagramURL),
        })),
    nodesFromAPI: (nds) => {
        const nodesById = new Map(nds.map((node) => [node.id, node]));

        function getNodeDepth(nodeId: string): number {
            let depth = 0;
            let currentNode = nodesById.get(nodeId);
            const visited = new Set([nodeId]);

            while (currentNode?.parent) {
                const parentId = currentNode.parent;

                if (visited.has(parentId)) {
                    throw new Error(`Cycle detected in node hierarchy at node ${parentId}`);
                }

                const parentNode = nodesById.get(parentId);

                if (!parentNode) {
                    throw new Error(`Parent node with ID ${parentId} not found for node ${currentNode.id}`);
                }

                visited.add(parentId);
                depth++;
                currentNode = parentNode;
            }

            return depth;
        }

        const mapped: Node[] = nds.map((e) => ({
            id: e.id,
            type: classifierTypeFromApi(e.classifier.type),

            position: {
                x: e.x_position ?? 0,
                y: e.y_position ?? 0,
            },

            data: {
                ...classifierDataFromApi(e.classifier.data),
                type: classifierTypeFromApi(e.classifier.type),
                classifierId: e.classifier.id,
                systemId: e.classifier.system,
                height: e.height,
                width: e.width,
                color: e.color,
                font: e.font,
            },

            parentNode: e.parent ?? null,
            connectable: true,
            zIndex: getNodeDepth(e.id),
        }));

        const parentNodeIds = new Set(mapped.map((node) => node.parentNode));
        const isLane = (n) => n.type === "swimlane" && !!n.data.parent;
        const lanes = mapped.filter(isLane);

        const nodes = mapped
            .filter((n) => !isLane(n))
            .map((n) =>
                n.type === "swimlane"
                    ? {
                        ...n,
                        type: "swimlanegroup",
                        data: {
                            ...n.data,
                            type: "swimlanegroup",
                            swimlanes: lanes
                                .filter((l) => l.data.parent === n.data.classifierId)
                                .map((l, index) => ({
                                    nodeId: l.id,
                                    classifierId: l.data.classifierId,
                                    actor: l.data.actor,
                                    label: l.data.actor?.name ?? `Swimlane ${index + 1}`,
                                }))
                                .sort((a, b) => {
                                    const order: string[] = n.data.child_order ?? [];
                                    const aIndex = order.indexOf(a.classifierId);
                                    const bIndex = order.indexOf(b.classifierId);
                                    return (aIndex < 0 ? order.length : aIndex) -
                                        (bIndex < 0 ? order.length : bIndex);
                                }),
                        },
                    }
                    : n,
            );

        set(() => ({
            nodes: nodes
                .sort((a, b) => (a.zIndex ?? 0) - (b.zIndex ?? 0))
                .map((node) => parentNodeIds.has(node.id) || node.data.swimlanes?.length
                    // Set the rendered layer directly so selection cannot raise the fill above edges.
                    ? { ...node, style: { zIndex: -1 } }
                    : node,
                ),
        }));
    },
    edgesFromAPI: (eds) =>
        set(() => ({
            edges: eds.map((e) => ({
                id: e?.id,
                type: "floating",
                markerEnd: `${e?.relation?.type}-end`,
                markerStart: `${e?.relation?.type}-start`,
                source: e?.source,
                target: e?.target,
                data: {
                    ...(e?.relation?.type === "controlflow"
                        ? controlFlowFromApi(e.relation.data ?? {})
                        : e?.relation?.data ?? {}),
                    multiplicity: multiplicityFromApi(e?.relation?.data?.multiplicity),
                    type: e?.relation?.type,
                    relationId: e?.relation?.id,
                    edge_data: {
                        width: e?.width,
                        color: e?.color,
                        font: e?.font,
                        rounded: e?.rounded,
                        source_offset: e?.source_offset,
                        target_offset: e?.target_offset,
                        position_handlers: (e?.control_points ?? []).map((point) => ({
                            x: point.x_position,
                            y: point.y_position,
                        })),
                    },
                },
            })),
        })),
    relatedDiagramsFromAPI: (rds) => {
        set(() => {
            // Map relatedDiagrams from API response
            const relatedDiagrams = rds.map((e) => ({
                id: e?.id,
                name: e?.name,
                type: e?.type,
                nodes: e?.nodes.map((n) => ({
                    id: n?.id,
                    name: n?.name,
                    type: n?.type,
                    cls: n?.cls,
                    actorNode: n?.actorNode,
                    classAttributes: n?.classAttributes,
                })),
            }));

            // Compute uniqueActors from relatedDiagrams
            const uniqueActors = Array.from(
                relatedDiagrams
                    .filter((diagram) => diagram.type === "usecase")
                    .flatMap((diagram) => diagram.nodes)
                    .filter((node) => node.type === "actor")
                    .reduce((map, node) => {
                        map.set(node.name, node);
                        return map;
                    }, new Map<string, RelatedNode>())
                    .values()
            );

            return { relatedDiagrams, uniqueActors };
        });
    }
}));


