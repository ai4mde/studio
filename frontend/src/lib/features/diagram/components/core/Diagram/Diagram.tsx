import { useAtom } from "jotai";
import React, { useEffect, useRef, useMemo } from "react";
import { createPortal } from "react-dom";
import { LinearProgress } from "@mui/joy";
import { toSvg } from 'html-to-image';
import { Download, Move3d } from 'lucide-react';
import { Background, ControlButton, Controls, ReactFlow, Node } from "reactflow";
import "reactflow/dist/style.css";

import {
    onEdgeContextMenu,
    onMove,
    onNodeClick,
    onNodeContextMenu,
    onPaneClick,
    onPaneContextMenu,
    onSelectionContextMenu,
} from "$diagram/events";
import { autoLayoutDiagram } from "../../../../../../api/diagram/diagram";
import { useDiagram, useRelatedDiagrams } from "$diagram/queries";
import { useDiagramStore } from "$diagram/stores";
import { ContextMenus } from "$diagram/components/context";
import { DiagramControls } from "$diagram/components/toolbar";
import { nodeTypes } from "$diagram/components/core/Node/Node";
import {
    FloatingConnectionLine,
    Markers,
    edgeTypes,
} from "$diagram/components/edges";
import { Listeners } from "$diagram/components/listeners";
import { Modals } from "$diagram/components/modals";
import { CommandMenu } from "$diagram/components/prompt";
import { Screens } from "$diagram/components/screens";
import {
    useEditConnectionModal,
    useEditNodeModal,
    useNewConnectionModal,
} from "$diagram/stores/modals";
import { queryClient } from "$shared/hooks/queryClient";
import { navigationPortalAtom } from "$shared/hooks/navigationPortal";
import { useSystem } from "../../../../../../api/metadata/hooks/system";
import { queryKeys } from "../../../../../../api/querykeys";


const multiSelectionKeyCodes = ["Meta", "Shift"];

type Props = {
    diagram: string;
};

// Overlapping nodes: smaller ones go in front of larger ones. The nesting depth
// (the zIndex nodesFromAPI gives each node) stays the first rule, so children
// stay in front of their parent; within a level, the size decides.
// React Flow measures each node after drawing it (node.width / node.height).
const stackBySize = (nodes: Node[]): Node[] => {
    const area = (n: Node) => (n.width && n.height ? n.width * n.height : Infinity);
    const largestFirst = [...nodes].sort((a, b) =>
        area(a) === area(b) ? 0 : area(a) > area(b) ? -1 : 1,
    );
    const rank = new Map(largestFirst.map((n, i) => [n.id, i]));

    return nodes.map((n) => ({
        ...n,
        zIndex: (n.zIndex ?? 0) * 1000 + (rank.get(n.id) ?? 0),
    }));
};

const Diagram: React.FC<Props> = ({ diagram }) => {
    const diagramStore = useDiagramStore();
    const [navRef] = useAtom(navigationPortalAtom);
    const { data, isSuccess, dataUpdatedAt } = useDiagram(diagram);
    const systemId = data?.system ?? "";
    const { data: system } = useSystem(systemId);
    const { relatedDiagrams } = useRelatedDiagrams(systemId);
    const editNodeModal = useEditNodeModal();
    const newConnectionModal = useNewConnectionModal();
    const editConnectionModal = useEditConnectionModal();
    const flowRef = useRef<HTMLDivElement>(null);

    // On load, push the diagram URL to the diagram store as well
    useEffect(() => {
        diagramStore.setDiagramID(diagram);

        if (isSuccess) {
            diagramStore.setType(data.type);
            diagramStore.setSystem(data.system);
        }
    }, [isSuccess]);

    // The diagram only knows its system, the project and system name come from the system
    useEffect(() => {
        if (!system) return;

        diagramStore.setProject(system.project);
        diagramStore.setSystem(systemId, system.name);
    }, [system?.project, system?.name, systemId]);

    // If our data changes, force-update the state of the nodes or edges
    useEffect(
        () => diagramStore.nodesFromAPI(data?.nodes ?? []),
        [dataUpdatedAt],
    );
    useEffect(
        () => diagramStore.edgesFromAPI(data?.edges ?? []),
        [dataUpdatedAt],
    );
    useEffect(
        () => diagramStore.relatedDiagramsFromAPI(relatedDiagrams),
        [relatedDiagrams],
    )

    const stackedNodes = useMemo(
        () => stackBySize(diagramStore.nodes),
        [diagramStore.nodes],
    );

    if (!isSuccess) {
        return <LinearProgress className="absolute top-0 left-0 right-0" />;
    }

    return (
        <div
            style={{ height: "100%" }}
            ref={flowRef}
        >
            <Markers />
            <ReactFlow
                nodes={stackedNodes}
                onNodesChange={
                    diagramStore.lock ? diagramStore.onNodesChange : undefined
                }
                edges={diagramStore.edges}
                edgeTypes={edgeTypes}
                onEdgesChange={
                    diagramStore.lock ? diagramStore.onEdgesChange : undefined
                }
                nodeTypes={nodeTypes}
                onPaneContextMenu={onPaneContextMenu}
                onPaneClick={onPaneClick}
                elementsSelectable
                onMove={onMove}
                onNodeClick={onNodeClick}
                onNodeDoubleClick={(_, node) => {
                    editNodeModal.open(node.id);
                }}
                onNodeContextMenu={onNodeContextMenu}
                onEdgeDoubleClick={(_, edge) => {
                    editConnectionModal.open(edge.id);
                }}
                onEdgeContextMenu={onEdgeContextMenu}
                onSelectionContextMenu={onSelectionContextMenu}
                onConnectStart={() => diagramStore.setConnecting(true)}
                onConnectEnd={() => diagramStore.setConnecting(false)}
                autoPanOnConnect
                onConnect={(e) =>
                    e.source &&
                    e.target &&
                    newConnectionModal.open(e.source, e.target)
                }
                connectionLineComponent={FloatingConnectionLine}
                multiSelectionKeyCode={multiSelectionKeyCodes}
                snapToGrid
                fitView
            >
                <Background />
                <Controls showInteractive={false} >
                    <ControlButton title="auto layout" onClick={async () => {
                        await autoLayoutDiagram(diagram);
                        await queryClient.invalidateQueries({
                            queryKey: queryKeys.diagrams.detail(diagram),
                        });
                    }}>
                        <Move3d />
                    </ControlButton>
                    <ControlButton title="download svg" onClick={() => {
                        if (flowRef.current === null) return;
                        toSvg(flowRef.current, {
                            filter: node => !(
                                node?.classList?.contains('react-flow__minimap') ||
                                node?.classList?.contains('react-flow__controls') ||
                                node?.classList?.contains('react-flow__background')
                            ),
                        }).then(dataUrl => {
                            const a = document.createElement('a');
                            a.setAttribute('download', diagram + '.svg');
                            a.setAttribute('href', dataUrl);
                            a.click();
                        });
                    }}>
                        <Download />
                    </ControlButton>
                </Controls>
                <ContextMenus />
                <Modals />
                <Screens />
                <Listeners />

                {createPortal(<CommandMenu />, document.body)}

                {navRef.current &&
                    createPortal(<DiagramControls />, navRef.current)}

            </ReactFlow>
        </div>
    );
};

export default Diagram;
