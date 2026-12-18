import { fireEvent, render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createStore, Provider } from "jotai";
import { afterEach, describe, expect, it, vi } from "vitest";
import { MemoryRouter } from "react-router";

vi.mock("$lib/features/diagram/queries/diagram", () => ({ useDiagram: vi.fn() }));
vi.mock("$lib/features/ai/generatorAuth", () => ({ generatorPost: vi.fn() }));
vi.mock("react-use-websocket", () => ({
    default: () => ({ sendMessage: vi.fn(), lastJsonMessage: null, readyState: 1 }),
    ReadyState: { OPEN: 1 },
}));

import { useDiagram } from "$lib/features/diagram/queries/diagram";
import { generatorPost } from "$lib/features/ai/generatorAuth";
import { chatbotOpenAtom } from "$lib/features/chatbot/atoms";
import { ChatbotWindow } from "./ChatbotWindow";

describe("AI Refinement editor routes", () => {
    afterEach(() => {
        cleanup();
        vi.clearAllMocks();
    });

    for (const path of ["/process-generation/diagram/diagram-one", "/diagram/diagram-one"]) {
        it(`targets the saved system from ${path}`, async () => {
            vi.mocked(useDiagram).mockReturnValue({ data: { system_id: "system-one" } } as never);
            vi.mocked(generatorPost).mockResolvedValue({ data: {} } as never);
            const store = createStore();
            store.set(chatbotOpenAtom, true);
            const client = new QueryClient();

            render(
                <Provider store={store}>
                    <QueryClientProvider client={client}>
                        <MemoryRouter initialEntries={[path]}>
                            <ChatbotWindow />
                        </MemoryRouter>
                    </QueryClientProvider>
                </Provider>,
            );

            expect(screen.getByText("AI Refinement")).toBeTruthy();
            expect(useDiagram).toHaveBeenCalledWith("diagram-one");
            const instruction = screen.getByPlaceholderText("Add a compliance review before approval.");
            fireEvent.change(instruction, {
                target: { value: "Clarify the approval step." },
            });
            fireEvent.submit(instruction.closest("form")!);
            await waitFor(() => expect(generatorPost).toHaveBeenCalledWith("/v1/refine-model", {
                system_id: "system-one",
                instruction: "Clarify the approval step.",
                pipeline_profile: "semantic_deterministic",
            }));
        });
    }
});
