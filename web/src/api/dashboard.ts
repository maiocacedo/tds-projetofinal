import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { request } from '../auth/apiClient';
import { queryKeys } from './queryKeys';
import { choreFrequencySchema, choreStatusSchema, choreTypeSchema } from './chores';

export const dashboardSplitSchema = z.object({
  id: z.string(),
  expenseId: z.string().nullish(),
  userId: z.string(),
  amountDue: z.number(),
  proposedAmountDue: z.number().nullish(),
  isPaid: z.boolean(),
  userName: z.string().nullish(),
  paidAt: z.string().nullish(),
  receivedConfirmedAt: z.string().nullish(),
  dueDate: z.string().nullish(),
  expenseTitle: z.string().nullish(),
});

export type DashboardSplit = z.infer<typeof dashboardSplitSchema>;

export const dashboardChoreSchema = z.object({
  id: z.string(),
  houseId: z.string(),
  description: z.string(),
  choreType: choreTypeSchema.nullish(),
  frequency: choreFrequencySchema.nullish(),
  status: choreStatusSchema,
  currentAssigneeId: z.string().nullish(),
  currentAssigneeName: z.string().nullish(),
  effectiveAssigneeId: z.string().nullish(),
  effectiveAssigneeName: z.string().nullish(),
  temporaryAssigneeId: z.string().nullish(),
  temporaryAssigneeName: z.string().nullish(),
  nextAssigneeId: z.string().nullish(),
  nextAssigneeName: z.string().nullish(),
  lastResetDate: z.string().nullish(),
  completionsThisCycle: z.number().int().nullish(),
  requiredCompletions: z.number().int().nullish(),
  delayedThisCycle: z.boolean().nullish(),
  linkedToGroceries: z.boolean().nullish(),
  rotationOrder: z.array(z.string()).nullish(),
  cycleNumber: z.number().int().nullish(),
  reopenedById: z.string().nullish(),
  reopenedByName: z.string().nullish(),
  reopenedAt: z.string().nullish(),
});

export type DashboardChore = z.infer<typeof dashboardChoreSchema>;

export const dashboardDelayedChoreSchema = z.object({
  id: z.string(),
  description: z.string(),
  assigneeName: z.string().nullish(),
});

export type DashboardDelayedChore = z.infer<typeof dashboardDelayedChoreSchema>;

export const dashboardPointsSchema = z.object({
  mineThisMonth: z.number(),
  houseThisMonth: z.number(),
});

export type DashboardPoints = z.infer<typeof dashboardPointsSchema>;

export const dashboardUserRefSchema = z.object({
  id: z.string(),
  name: z.string().nullish(),
});

export type DashboardUserRef = z.infer<typeof dashboardUserRefSchema>;

export const dashboardGrocerySchema = z.object({
  id: z.string(),
  houseId: z.string(),
  itemName: z.string(),
  quantity: z.number(),
  assigneeId: z.string().nullish(),
  isPurchased: z.boolean(),
  createdById: z.string().nullish(),
  purchasedById: z.string().nullish(),
  createdBy: dashboardUserRefSchema.nullish(),
  assignee: dashboardUserRefSchema.nullish(),
  purchasedBy: dashboardUserRefSchema.nullish(),
  purchasedAt: z.string().nullish(),
});

export type DashboardGrocery = z.infer<typeof dashboardGrocerySchema>;

export const dashboardSchema = z.object({
  houseId: z.string(),
  houseName: z.string(),
  totalPendingAmountForUser: z.number(),
  pendingSplitsForUser: z.array(dashboardSplitSchema).default([]),
  houseChores: z.array(dashboardChoreSchema).default([]),
  delayedChores: z.array(dashboardDelayedChoreSchema).optional(),
  points: dashboardPointsSchema.nullish(),
  pendingGroceries: z.array(dashboardGrocerySchema).default([]),
  pendingMatchRequestsCount: z.number().int().default(0),
});

export type DashboardResponse = z.infer<typeof dashboardSchema>;

const MS_PER_DAY = 1000 * 60 * 60 * 24;
const saoPauloDateFormatter = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

export function dashboardDateOffset(days: number, now: Date = new Date()): string {
  const today = new Date(`${saoPauloDateFormatter.format(now)}T00:00:00Z`);
  today.setUTCDate(today.getUTCDate() + days);
  return today.toISOString().slice(0, 10);
}

/**
 * Faz o parse de `"YYYY-MM-DD"` como data local (`new Date(y, m - 1, d)`),
 * evitando o deslocamento de fuso UTC-3 de `new Date("YYYY-MM-DD")`.
 */
export function parseLocalDate(dateStr: string | null | undefined): Date | null {
  if (!dateStr) return null;
  const parts = dateStr.split('-');
  if (parts.length !== 3) return null;
  const year = Number(parts[0]);
  const month = Number(parts[1]);
  const day = Number(parts[2]);
  if (
    !Number.isInteger(year) ||
    !Number.isInteger(month) ||
    !Number.isInteger(day)
  ) {
    return null;
  }
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  return date;
}

/** Diferença entre datas do calendário de São Paulo, sem comparar horários. */
export function getDueDateDiffDays(
  dueDate: string | null | undefined,
  now: Date = new Date(),
): number | null {
  const parsed = parseLocalDate(dueDate);
  if (!parsed) return null;
  const dueDay = Date.UTC(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  const today = Date.parse(`${dashboardDateOffset(0, now)}T00:00:00Z`);
  return (dueDay - today) / MS_PER_DAY;
}

export function fetchDashboard(houseId: string): Promise<DashboardResponse> {
  return request(`/api/houses/${encodeURIComponent(houseId)}/dashboard`, {
    schema: dashboardSchema,
  });
}

export function useDashboardQuery(houseId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.dashboard(houseId ?? ''),
    queryFn: () => fetchDashboard(houseId as string),
    enabled: Boolean(houseId),
  });
}

export function payExpenseFromDashboard(
  houseId: string,
  expenseId: string,
): Promise<unknown> {
  return request(
    `/api/houses/${encodeURIComponent(houseId)}/expenses/${encodeURIComponent(expenseId)}/pay`,
    { method: 'PUT' },
  );
}

export function assignGroceryFromDashboard(
  houseId: string,
  itemId: string,
): Promise<unknown> {
  return request(
    `/api/houses/${encodeURIComponent(houseId)}/groceries/${encodeURIComponent(itemId)}/assign`,
    { method: 'PUT' },
  );
}

export function usePayExpenseFromDashboardMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (expenseId: string) => payExpenseFromDashboard(houseId, expenseId),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) }),
        queryClient.invalidateQueries({
          queryKey: queryKeys.expenseSummary(houseId),
        }),
        queryClient.invalidateQueries({ queryKey: queryKeys.points }),
      ]),
  });
}

export function useAssignGroceryFromDashboardMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (itemId: string) => assignGroceryFromDashboard(houseId, itemId),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: queryKeys.dashboard(houseId) }),
        queryClient.invalidateQueries({ queryKey: queryKeys.groceries(houseId) }),
      ]),
  });
}
