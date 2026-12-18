import { render, screen, cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter, Route, Routes } from "react-router";

vi.mock("$diagram/components/core/Diagram/Diagram", () => ({
    default: ({ diagram }: { diagram: string }) => <div>Editor {diagram}</div>,
}));
vi.mock("$diagram/components/hitl/HitlPanel", () => ({
    default: ({ diagramId }: { diagramId: string }) => <aside>HITL {diagramId}</aside>,
}));
vi.mock("$diagram/queries", () => ({ useDiagram: vi.fn() }));
vi.mock("$lib/features/ai/queries", () => ({ useSystemRevisions: vi.fn() }));

import { useDiagram } from "$diagram/queries";
import { useSystemRevisions } from "$lib/features/ai/queries";
import DiagramPage from "../../../../routes/diagram/[diagramId]/index";

const openDiagram = () => render(
    <MemoryRouter initialEntries={["/diagram/diagram-one"]}>
        <Routes>
            <Route path="/diagram/:diagramId" element={<DiagramPage />} />
        </Routes>
    </MemoryRouter>,
);

describe("Projects diagram route", () => {
    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
    });

    it("reopens an AI activity diagram with the existing HITL panel", () => {
        vi.mocked(useDiagram).mockReturnValue({ data: { type: "activity", system_id: "system-one" } } as never);
        vi.mocked(useSystemRevisions).mockReturnValue({ data: {
            current_revision_id: "revision-one",
            process_text: "Review the request.",
            revisions: [{ revision_id: "revision-one", is_current: true, pipeline_profile: "semantic_deterministic" }],
        } } as never);

        const firstVisit = openDiagram();
        expect(screen.getByText("Editor diagram-one")).toBeTruthy();
        expect(screen.getByText("HITL diagram-one")).toBeTruthy();
        firstVisit.unmount();

        openDiagram();
        expect(screen.getByText("HITL diagram-one")).toBeTruthy();
        expect(useSystemRevisions).toHaveBeenCalledWith("system-one");
    });

    it("keeps a manual activity diagram in the diagram-only editor", () => {
        vi.mocked(useDiagram).mockReturnValue({ data: { type: "activity", system_id: "manual-system" } } as never);
        vi.mocked(useSystemRevisions).mockReturnValue({ data: {
            current_revision_id: null, process_text: null, revisions: [],
        } } as never);

        openDiagram();
        expect(screen.getByText("Editor diagram-one")).toBeTruthy();
        expect(screen.queryByText("HITL diagram-one")).toBeNull();
    });

    it("does not request revision history for a non-activity diagram", () => {
        vi.mocked(useDiagram).mockReturnValue({ data: { type: "classes", system_id: "system-one" } } as never);
        vi.mocked(useSystemRevisions).mockReturnValue({ data: undefined } as never);

        openDiagram();
        expect(useSystemRevisions).toHaveBeenCalledWith(undefined);
        expect(screen.queryByText("HITL diagram-one")).toBeNull();
    });
});
