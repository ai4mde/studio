import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("$lib/features/ai/queries", () => ({ useSystemRevisions: vi.fn() }));
vi.mock("$lib/features/diagram/queries/diagram", () => ({ useDiagram: vi.fn() }));
vi.mock("$lib/features/ai/generatorAuth", () => ({ generatorPost: vi.fn() }));
vi.mock("html-to-image", () => ({ toPng: vi.fn(async () => "data:image/png;base64,test") }));
vi.mock("$lib/features/diagram/editorPersistence", () => ({
    useEditorPersistence: (select: (state: object) => unknown) =>
        select({ pendingByDiagram: {}, failures: {} }),
    waitForEditorPersistence: vi.fn(async () => {}),
}));

import { useSystemRevisions } from "$lib/features/ai/queries";
import { generatorPost } from "$lib/features/ai/generatorAuth";
import { useDiagram } from "$lib/features/diagram/queries/diagram";
import { HitlPanel } from "./HitlPanel";

describe("Error Agent in the HITL panel", () => {
    let revisionId: string;

    beforeEach(() => {
        vi.clearAllMocks();
        document.querySelector(".react-flow")?.remove();
        const flow = document.createElement("div");
        flow.className = "react-flow";
        const fitView = document.createElement("button");
        fitView.className = "react-flow__controls-fitview";
        const node = document.createElement("div");
        node.className = "react-flow__node";
        const edge = document.createElementNS("http://www.w3.org/2000/svg", "g");
        edge.classList.add("react-flow__edge");
        const bounds = { left: 10, top: 10, right: 110, bottom: 110, width: 100, height: 100 };
        Object.defineProperty(flow, "getBoundingClientRect", { value: () => ({ ...bounds, left: 0, top: 0, right: 200, bottom: 200 }) });
        Object.defineProperty(node, "getBoundingClientRect", { value: () => bounds });
        Object.defineProperty(edge, "getBoundingClientRect", { value: () => bounds });
        flow.append(fitView, node, edge);
        document.body.append(flow);
        revisionId = "revision-one";
        vi.mocked(useDiagram).mockReturnValue({
            data: { system_id: "system-one", name: "Review model", nodes: [{}], edges: [{}] },
            isSuccess: true,
        } as never);
        vi.mocked(useSystemRevisions).mockImplementation(() => ({
            data: {
                system_id: "system-one",
                process_text: "Review the request.",
                current_revision_id: revisionId,
                revisions: [{
                    revision_id: revisionId,
                    revision_index: revisionId === "revision-one" ? 0 : 1,
                    revision_origin: "baseline",
                    is_current: true,
                }],
            },
            isLoading: false,
            isError: false,
        } as never));
    });

    it("shows plain text and clears it when the current revision changes", async () => {
        vi.mocked(generatorPost).mockResolvedValue({
            data: { response: "Potential error: rejected route continues.\nSuggested refinement instruction: End the rejected route.", revision_id: revisionId },
        } as never);
        const client = new QueryClient();
        const view = render(
            <QueryClientProvider client={client}>
                <HitlPanel diagramId="diagram-one" />
            </QueryClientProvider>,
        );

        fireEvent.click(screen.getByRole("button", { name: "Detect Errors" }));
        await waitFor(() => expect(screen.getByText(/Potential error: rejected route continues/)).toBeTruthy());
        expect(generatorPost).toHaveBeenCalledWith("/v1/detect-errors", {
            system_id: "system-one",
            revision_id: "revision-one",
            diagram_id: "diagram-one",
            image_data_url: "data:image/png;base64,test",
        });
        expect(generatorPost).toHaveBeenCalledTimes(1);

        revisionId = "revision-two";
        view.rerender(
            <QueryClientProvider client={client}>
                <HitlPanel diagramId="diagram-one" />
            </QueryClientProvider>,
        );
        await waitFor(() => expect(screen.queryByText(/Potential error: rejected route continues/)).toBeNull());
    });

    it("separates multiple issues and copies only the chosen instruction", async () => {
        const writeText = vi.fn(async () => {});
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText } });
        vi.mocked(generatorPost).mockResolvedValue({ data: {
            revision_id: revisionId,
            response: [
                "1. Issue: The approved branch skips recording.",
                "Explanation: Recording is required before notification.",
                "Suggested refinement instruction: Record approved leave before notifying the employee. Keep the rejection branch unchanged.",
                "",
                "2. **Issue:** The rejected branch records leave.",
                "**Explanation:** Rejected leave should not be recorded.",
                "**Suggested refinement instruction:** Notify the employee of rejection without recording leave. Keep the approved branch unchanged.",
            ].join("\n"),
        } } as never);
        render(<QueryClientProvider client={new QueryClient()}><HitlPanel diagramId="diagram-one" /></QueryClientProvider>);

        fireEvent.click(screen.getByRole("button", { name: "Detect Errors" }));
        await waitFor(() => expect(screen.getAllByRole("button", { name: "Copy instruction" })).toHaveLength(2));
        expect(screen.getByText("The approved branch skips recording.")).toBeTruthy();
        expect(screen.getByText("Recording is required before notification.")).toBeTruthy();
        fireEvent.click(screen.getAllByRole("button", { name: "Copy instruction" })[1]);
        await waitFor(() => expect(writeText).toHaveBeenCalledWith(
            "Notify the employee of rejection without recording leave. Keep the approved branch unchanged.",
        ));
        expect(writeText).toHaveBeenCalledTimes(1);
    });

    it("shows the complete original response when sections are incomplete", async () => {
        const response = "Issue: The approved branch skips recording.\nSuggested refinement instruction: Record approved leave.";
        vi.mocked(generatorPost).mockResolvedValue({ data: { response, revision_id: revisionId } } as never);
        render(<QueryClientProvider client={new QueryClient()}><HitlPanel diagramId="diagram-one" /></QueryClientProvider>);

        fireEvent.click(screen.getByRole("button", { name: "Detect Errors" }));
        const fallback = await screen.findByText(/Issue: The approved branch skips recording/);
        expect(fallback.textContent).toBe(response);
        expect(screen.queryByRole("button", { name: "Copy instruction" })).toBeNull();
    });
});
