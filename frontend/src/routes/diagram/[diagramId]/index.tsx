import React from "react";
import Diagram from "$diagram/components/core/Diagram/Diagram";
import HitlPanel from "$diagram/components/hitl/HitlPanel";
import { useSystemRevisions } from "$lib/features/ai/queries";
import { useDiagram } from "$diagram/queries";
import { Navigate, useParams } from "react-router";

export const DiagramPage: React.FC = () => {
    const { diagramId } = useParams();
    const { data: diagram } = useDiagram(diagramId ?? "");
    const revisions = useSystemRevisions(
        diagram?.type === "activity" ? diagram.system_id : undefined,
    );
    const hasAiHistory = Boolean(
        revisions.data?.current_revision_id &&
        revisions.data?.process_text?.trim() &&
        revisions.data.revisions.some(
            (revision) =>
                revision.is_current &&
                revision.revision_id === revisions.data?.current_revision_id &&
                revision.pipeline_profile,
        ),
    );

    if (!diagramId) {
        return <Navigate to="/diagram"></Navigate>;
    }
    if (!hasAiHistory) {
        return <Diagram diagram={diagramId} />;
    }

    return (
        <div className="flex h-full w-full overflow-hidden">
            <div className="min-w-0 flex-1">
                <Diagram diagram={diagramId} />
            </div>
            <HitlPanel diagramId={diagramId} />
        </div>
    );
};

export default DiagramPage;
