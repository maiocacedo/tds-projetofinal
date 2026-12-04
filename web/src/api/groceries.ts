import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { request } from '../auth/apiClient';
import { queryKeys } from './queryKeys';
import { userRefSchema } from './types';

export const UNPURCHASE_WINDOW_MS = 10 * 60 * 1000;

export const grocerySchema = z.object({
  id: z.string(),
  houseId: z.string(),
  itemName: z.string(),
  quantity: z.number().int(),
  assigneeId: z.string().nullable().default(null),
  isPurchased: z.boolean(),
  createdById: z.string().nullable().default(null),
  purchasedById: z.string().nullable().default(null),
  createdBy: userRefSchema.nullable().default(null),
  assignee: userRefSchema.nullable().default(null),
  purchasedBy: userRefSchema.nullable().default(null),
  purchasedAt: z.string().nullable().default(null),
});

export type GroceryResponse = z.infer<typeof grocerySchema>;

export interface GroceryItemPayload {
  itemName: string;
  quantity: number;
}

const enc = encodeURIComponent;

/**
 * Interpreta `LocalDateTime` UTC vindo da API sem offset (ex.: `2026-11-27T13:00:00`)
 * anexando `'Z'` quando não houver fuso explícito.
 */
export function parseUtcDateTime(value: string | null | undefined): Date | null {
  if (!value) return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  const hasOffset = /(?:Z|[+-]\d{2}(?::?\d{2})?)$/i.test(trimmed);
  const normalized = hasOffset ? trimmed : `${trimmed}Z`;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function isWithinUnpurchaseWindow(
  purchasedAt: string | null | undefined,
  nowMs: number = Date.now(),
): boolean {
  const date = parseUtcDateTime(purchasedAt);
  if (!date) return false;
  const elapsedMs = nowMs - date.getTime();
  return elapsedMs <= UNPURCHASE_WINDOW_MS;
}

export function fetchGroceries(houseId: string): Promise<GroceryResponse[]> {
  return request(`/api/houses/${enc(houseId)}/groceries`, {
    schema: z.array(grocerySchema),
  });
}

export function createGrocery(
  houseId: string,
  payload: GroceryItemPayload,
): Promise<GroceryResponse> {
  return request(`/api/houses/${enc(houseId)}/groceries`, {
    method: 'POST',
    json: payload,
    schema: grocerySchema,
  });
}

export function updateGrocery(
  houseId: string,
  itemId: string,
  payload: GroceryItemPayload,
): Promise<GroceryResponse> {
  return request(`/api/houses/${enc(houseId)}/groceries/${enc(itemId)}`, {
    method: 'PUT',
    json: payload,
    schema: grocerySchema,
  });
}

export function deleteGrocery(houseId: string, itemId: string): Promise<void> {
  return request<void>(`/api/houses/${enc(houseId)}/groceries/${enc(itemId)}`, {
    method: 'DELETE',
  });
}

export function assignGrocery(
  houseId: string,
  itemId: string,
): Promise<GroceryResponse> {
  return request(`/api/houses/${enc(houseId)}/groceries/${enc(itemId)}/assign`, {
    method: 'PUT',
    schema: grocerySchema,
  });
}

export async function unassignGrocery(
  houseId: string,
  itemId: string,
): Promise<void> {
  await request<GroceryResponse | undefined>(
    `/api/houses/${enc(houseId)}/groceries/${enc(itemId)}/assign`,
    {
      method: 'DELETE',
    },
  );
}

export function purchaseGrocery(
  houseId: string,
  itemId: string,
): Promise<GroceryResponse> {
  return request(`/api/houses/${enc(houseId)}/groceries/${enc(itemId)}/purchase`, {
    method: 'PUT',
    schema: grocerySchema,
  });
}

export function unpurchaseGrocery(
  houseId: string,
  itemId: string,
): Promise<GroceryResponse> {
  return request(
    `/api/houses/${enc(houseId)}/groceries/${enc(itemId)}/unpurchase`,
    {
      method: 'PUT',
      schema: grocerySchema,
    },
  );
}

export function useGroceriesQuery(houseId: string | undefined) {
  return useQuery({
    queryKey: queryKeys.groceries(houseId ?? ''),
    queryFn: () => fetchGroceries(houseId as string),
    enabled: Boolean(houseId),
  });
}

export function useCreateGroceryMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: GroceryItemPayload) => createGrocery(houseId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.groceries(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(houseId) }),
      ]);
    },
  });
}

export function useUpdateGroceryMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ itemId, ...payload }: GroceryItemPayload & { itemId: string }) =>
      updateGrocery(houseId, itemId, payload),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.groceries(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(houseId) }),
      ]);
    },
  });
}

export function useDeleteGroceryMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => deleteGrocery(houseId, itemId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.groceries(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(houseId) }),
      ]);
    },
  });
}

export function useAssignGroceryMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => assignGrocery(houseId, itemId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.groceries(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(houseId) }),
      ]);
    },
  });
}

export function useUnassignGroceryMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => unassignGrocery(houseId, itemId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.groceries(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(houseId) }),
      ]);
    },
  });
}

export function usePurchaseGroceryMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => purchaseGrocery(houseId, itemId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.groceries(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.points }),
      ]);
    },
  });
}

export function useUnpurchaseGroceryMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => unpurchaseGrocery(houseId, itemId),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.groceries(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.points }),
      ]);
    },
  });
}
