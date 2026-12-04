import { useCallback } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { queryKeys } from "../../querykeys";
import { listClassifiers } from "../classifier";
import {
    createAttribute,
    updateAttribute,
    deleteAttribute,
    createOperation,
    updateOperation,
    deleteOperation,
    createLiteral,
    updateLiteral,
    deleteLiteral,
} from "../classMembers";
import type { AttributeRead, OperationRead, EnumLiteralRead } from "../classMembers";


// Attributes and operations come with the class itself (ClassClassifierRead),
// so take them from the classifier list. All nodes share that one request.
const useClassMembers = <T,>(
    classifierId: string | null | undefined,
    key: "attributes" | "operations" | "literals",
) => {
    const select = useCallback(
        (classifiers: any[]): T[] =>
            classifiers.find((c) => c.id === classifierId)?.data?.[key] ?? [],
        [classifierId, key],
    );

    return useQuery({
        queryKey: queryKeys.classifiers.list({}),
        queryFn: () => listClassifiers({}),
        enabled: Boolean(classifierId),
        select,
    });
};

export const useAttributes = (classifierId: string | null | undefined) =>
    useClassMembers<AttributeRead>(classifierId, "attributes");

export const useOperations = (classifierId: string | null | undefined) =>
    useClassMembers<OperationRead>(classifierId, "operations");

// Compare the edited list with what the server has and send
// a delete, update or create for each item that differs
const syncItems = async <T extends { id?: string | null }>(
    original: T[],
    edited: T[],
    toPayload: (item: T) => Record<string, unknown>,
    api: {
        create: (payload: any) => Promise<unknown>;
        update: (id: string, payload: any) => Promise<unknown>;
        remove: (id: string) => Promise<unknown>;
    },
) => {
    const editedIds = new Set(edited.map((item) => item.id).filter(Boolean));

    for (const item of original) {
        if (item.id && !editedIds.has(item.id)) {
            await api.remove(item.id);
        }
    }

    for (const item of edited) {
        const payload = toPayload(item);

        if (!item.id) {
            await api.create(payload);
            continue;
        }

        const before = original.find((o) => o.id === item.id);
        if (before && JSON.stringify(toPayload(before)) !== JSON.stringify(payload)) {
            await api.update(item.id, payload);
        }
    }
};

export const useSaveAttributes = (classifierId: string) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ original, edited }: { original: any[]; edited: any[] }) =>
            syncItems(
                original,
                edited,
                (a) => ({
                    name: a.name ?? "",
                    type: a.type,
                    derived: !!a.derived,
                    ...(typeof a.enum === "string" ? { enum_id: a.enum } : {}),
                    description: a.description ?? null,
                    body: a.body ?? null,
                }),
                {
                    create: (payload) => createAttribute(classifierId, payload),
                    update: updateAttribute,
                    remove: deleteAttribute,
                },
            ),

        onSettled: () =>
            queryClient.invalidateQueries({ queryKey: queryKeys.classifiers.all }),
    });
};

export const useSaveOperations = (classifierId: string) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: ({ original, edited }: { original: any[]; edited: any[] }) =>
            syncItems(
                original,
                edited,
                (o) => ({
                    name: o.name ?? "",
                    type: o.type,
                    description: o.description ?? null,
                    body: o.body ?? null,
                }),
                {
                    create: (payload) => createOperation(classifierId, payload),
                    update: updateOperation,
                    remove: deleteOperation,
                },
            ),

        onSettled: () =>
            queryClient.invalidateQueries({ queryKey: queryKeys.classifiers.all }),
    });
};

export const useLiterals = (classifierId: string | null | undefined) =>
    useClassMembers<EnumLiteralRead>(classifierId, "literals");

// The editor works with a list of strings. Match it to the saved literals by
// position: update the ones that changed, delete the extra ones and create
// the new ones, each with its position as order.
export const useSaveLiterals = (classifierId: string, diagramId: string) => {
    const queryClient = useQueryClient();

    return useMutation({
        mutationFn: async ({
            original,
            edited,
        }: {
            original: EnumLiteralRead[];
            edited: string[];
        }) => {
            const saved = [...original].sort((a, b) => a.order - b.order);

            for (const [order, value] of edited.entries()) {
                const existing = saved[order];
                if (!existing) {
                    await createLiteral(classifierId, { value, order });
                } else if (existing.value !== value || existing.order !== order) {
                    await updateLiteral(existing.id!, { value, order });
                }
            }

            for (const extra of saved.slice(edited.length)) {
                await deleteLiteral(extra.id!);
            }
        },
        onSettled: () => {
            queryClient.invalidateQueries({ queryKey: queryKeys.classifiers.all });
            queryClient.invalidateQueries({ queryKey: queryKeys.diagrams.detail(diagramId) });
        },
    });
};