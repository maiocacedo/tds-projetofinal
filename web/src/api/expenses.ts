import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { ApiError, refreshAccessToken, request } from '../auth/apiClient';
import { getAccessToken } from '../auth/tokenStore';
import { queryKeys } from './queryKeys';
import { userRefSchema } from './types';

// ---------------------------------------------------------------------------
// Schemas Zod (sem `.strict()` — campos extras do backend passam sem quebrar).
// LocalDate / LocalDateTime chegam sem offset → sempre `z.string()`.
// ---------------------------------------------------------------------------

export const splitTypeSchema = z.enum([
  'EQUAL',
  'CUSTOM_PENDING',
  'CUSTOM_APPROVED',
]);
export type SplitType = z.infer<typeof splitTypeSchema>;

export const splitModeSchema = z.enum(['AMOUNT', 'PERCENTAGE']);
export type SplitMode = z.infer<typeof splitModeSchema>;

export const splitVoteSchema = z.enum(['APPROVE', 'REJECT']);
export type SplitVote = z.infer<typeof splitVoteSchema>;

export const expenseSplitSchema = z.object({
  id: z.string(),
  userId: z.string(),
  userName: z.string().nullable().default(null),
  amountDue: z.number(),
  proposedAmountDue: z.number().nullable().default(null),
  isPaid: z.boolean(),
  paidAt: z.string().nullable().default(null),
  receivedConfirmedAt: z.string().nullable().default(null),
});

export type ExpenseSplit = z.infer<typeof expenseSplitSchema>;

export const expenseSchema = z.object({
  id: z.string(),
  houseId: z.string(),
  title: z.string(),
  totalAmount: z.number(),
  dueDate: z.string(),
  hasAttachment: z.boolean().default(false),
  splitType: splitTypeSchema,
  splits: z.array(expenseSplitSchema).default([]),
  paidBy: userRefSchema.nullable().default(null),
  createdById: z.string().nullable().default(null),
  recurringDay: z.number().int().nullable().default(null),
  recurrenceActive: z.boolean().default(false),
});

export type Expense = z.infer<typeof expenseSchema>;

export const debtByCreditorSchema = z.object({
  creditorId: z.string(),
  creditorName: z.string().nullable().optional(),
  amount: z.number(),
});

export type DebtByCreditor = z.infer<typeof debtByCreditorSchema>;

export const owedToMeSchema = z.object({
  debtorId: z.string(),
  debtorName: z.string().nullable().optional(),
  amount: z.number(),
});

export type OwedToMe = z.infer<typeof owedToMeSchema>;

export const memberTransparencySchema = z.object({
  userId: z.string(),
  name: z.string().nullable().optional(),
  paidCount: z.number().int(),
  totalCount: z.number().int(),
  openAmount: z.number(),
});

export type MemberTransparency = z.infer<typeof memberTransparencySchema>;

export const expenseSummarySchema = z.object({
  myDebts: z.array(debtByCreditorSchema).default([]),
  owedToMe: z.array(owedToMeSchema).default([]),
  members: z.array(memberTransparencySchema).default([]),
});

export type ExpenseSummary = z.infer<typeof expenseSummarySchema>;

// ---------------------------------------------------------------------------
// Payloads de escrita
// ---------------------------------------------------------------------------

export interface CreateExpensePayload {
  title: string;
  totalAmount: number;
  dueDate: string;
  paidById?: string;
  recurringDay?: number | null;
  recurrenceActive?: boolean;
  /**
   * Boleto/comprovante em Base64 puro (sem prefixo `data:`). A API
   * (`CreateExpenseRequest.attachmentBase64`) grava os bytes e expõe só
   * `hasAttachment`; o download é `GET .../expenses/{id}/attachment`.
   */
  attachmentBase64?: string;
}

export interface UpdateExpensePayload {
  title: string;
  totalAmount: number;
  dueDate: string;
  paidById?: string;
  recurringDay?: number | null;
  recurrenceActive?: boolean;
}

export interface ProposeSplitItem {
  userId: string;
  amountOrPercentage: number;
}

export interface ProposeSplitPayload {
  splits: ProposeSplitItem[];
  splitMode: SplitMode;
}

export interface UpdateRecurrencePayload {
  active: boolean;
  day?: number | null;
}

// ---------------------------------------------------------------------------
// Helpers de dinheiro (centavos inteiros) e datas (America/Sao_Paulo / UTC)
// ---------------------------------------------------------------------------

const BRL_FORMATTER = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const APP_TIMEZONE = 'America/Sao_Paulo';
const OFFSET_PATTERN = /(?:[zZ]|[+-]\d{2}:\d{2})$/;

export function formatBRL(value: number): string {
  return BRL_FORMATTER.format(value);
}

export function toCents(amount: number): number {
  return Math.round(amount * 100);
}

export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

/**
 * Mapa `userId -> número` sem protótipo: ids como `__proto__` ou `constructor`
 * viram chaves comuns e nunca colidem com membros de `Object.prototype`.
 */
export type AmountsByUser = Record<string, number>;

export function createAmountsByUser(
  entries: Iterable<readonly [string, number]> = [],
): AmountsByUser {
  const result = Object.create(null) as AmountsByUser;
  for (const [key, value] of entries) {
    result[key] = value;
  }
  return result;
}

/** Lê só propriedades próprias (nunca herdadas do protótipo). */
export function getAmountForUser(
  amounts: Readonly<AmountsByUser> | undefined,
  userId: string,
): number | undefined {
  if (!amounts || !Object.prototype.hasOwnProperty.call(amounts, userId)) {
    return undefined;
  }
  return amounts[userId];
}

/** Cópia sem protótipo de `amounts` com `userId` definido como `value`. */
export function withAmountForUser(
  amounts: Readonly<AmountsByUser>,
  userId: string,
  value: number,
): AmountsByUser {
  const next = createAmountsByUser(Object.entries(amounts));
  next[userId] = value;
  return next;
}

/**
 * Divide `totalCents` igualmente entre `memberIds`, atribuindo eventuais
 * centavos de resto ao `payerId` (ou ao primeiro participante).
 */
export function computeEqualSplitCents(
  totalCents: number,
  memberIds: readonly string[],
  payerId: string | null,
): AmountsByUser {
  const result = createAmountsByUser();
  if (memberIds.length === 0) return result;
  const safeTotal = Math.max(0, Math.round(totalCents));
  const base = Math.floor(safeTotal / memberIds.length);
  const remainder = safeTotal - base * memberIds.length;
  const remainderTarget =
    payerId && memberIds.includes(payerId) ? payerId : memberIds[0];

  for (const id of memberIds) {
    result[id] = base + (id === remainderTarget ? remainder : 0);
  }
  return result;
}

/**
 * Converte percentuais (em basis points: 100% = 10_000) para centavos inteiros.
 * Participantes com 0% ficam sempre com 0 centavos. Quando a soma fecha 100%,
 * a diferença de arredondamento é fechada no `payerId` (se ativo) ou no primeiro
 * participante com percentual > 0.
 */
export function convertBpsToCents(
  totalCents: number,
  memberIds: readonly string[],
  bpsByUser: Readonly<AmountsByUser>,
  payerId: string | null,
): AmountsByUser {
  const result = createAmountsByUser();
  const safeTotal = Math.max(0, Math.round(totalCents));
  let totalBps = 0;
  let sumCents = 0;

  for (const id of memberIds) {
    const bps = Math.max(0, Math.round(getAmountForUser(bpsByUser, id) ?? 0));
    totalBps += bps;
    const cents = bps === 0 ? 0 : Math.floor((safeTotal * bps) / 10_000);
    result[id] = cents;
    sumCents += cents;
  }

  if (totalBps === 10_000 && sumCents !== safeTotal) {
    const diff = safeTotal - sumCents;
    const activeIds = memberIds.filter(
      (id) => (getAmountForUser(bpsByUser, id) ?? 0) > 0,
    );
    const target =
      payerId && activeIds.includes(payerId) ? payerId : activeIds[0];
    if (target) {
      result[target] = Math.max(0, (getAmountForUser(result, target) ?? 0) + diff);
    }
  }

  return result;
}

/** Data atual no fuso `America/Sao_Paulo` em formato `YYYY-MM-DD`. */
export function todayIsoDate(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: APP_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Formata `LocalDate` (`YYYY-MM-DD`) sem deslocamento de fuso. */
export function formatLocalDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(isoDate);
  if (!match) return isoDate;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

/**
 * Interpreta `LocalDateTime` vindo do backend sem offset como UTC (anexando `Z`)
 * e formata em data/hora local `pt-BR`.
 */
export function parseUtcDateTime(value: string | null): Date | null {
  if (!value) return null;
  const normalized = OFFSET_PATTERN.test(value) ? value : `${value}Z`;
  const date = new Date(normalized);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatUtcDateTime(value: string | null): string | null {
  const date = parseUtcDateTime(value);
  if (!date) return null;
  return new Intl.DateTimeFormat('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

/** Diferença em dias inteiros entre hoje (`America/Sao_Paulo`) e `dueDate`. */
export function daysUntilDue(dueDate: string, now: Date = new Date()): number {
  const todayStr = todayIsoDate(now);
  const parseParts = (s: string): number | null => {
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(s);
    if (!m) return null;
    return Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  const a = parseParts(todayStr);
  const b = parseParts(dueDate);
  if (a === null || b === null) return 0;
  return Math.round((b - a) / 86_400_000);
}

export function isPaymentOnTime(dueDate: string, now: Date = new Date()): boolean {
  return todayIsoDate(now) <= dueDate.slice(0, 10);
}

export function hasOtherMemberPayments(expense: Expense): boolean {
  const payerId = expense.paidBy?.id ?? null;
  return expense.splits.some(
    (split) => split.isPaid && split.amountDue > 0 && split.userId !== payerId,
  );
}

// ---------------------------------------------------------------------------
// Chamadas HTTP
// ---------------------------------------------------------------------------

const enc = encodeURIComponent;

export function fetchExpenses(houseId: string): Promise<Expense[]> {
  return request(`/api/houses/${enc(houseId)}/expenses`, {
    schema: z.array(expenseSchema),
  });
}

export function fetchExpenseSummary(houseId: string): Promise<ExpenseSummary> {
  return request(`/api/houses/${enc(houseId)}/expenses/summary`, {
    schema: expenseSummarySchema,
  });
}

export function createExpense(
  houseId: string,
  payload: CreateExpensePayload,
): Promise<Expense> {
  return request(`/api/houses/${enc(houseId)}/expenses`, {
    method: 'POST',
    json: payload,
    schema: expenseSchema,
  });
}

export function updateExpense(
  houseId: string,
  expenseId: string,
  payload: UpdateExpensePayload,
): Promise<Expense> {
  return request(`/api/houses/${enc(houseId)}/expenses/${enc(expenseId)}`, {
    method: 'PUT',
    json: payload,
    schema: expenseSchema,
  });
}

export function deleteExpense(
  houseId: string,
  expenseId: string,
): Promise<void> {
  return request(`/api/houses/${enc(houseId)}/expenses/${enc(expenseId)}`, {
    method: 'DELETE',
  });
}

export function proposeSplit(
  houseId: string,
  expenseId: string,
  payload: ProposeSplitPayload,
): Promise<Expense> {
  return request(
    `/api/houses/${enc(houseId)}/expenses/${enc(expenseId)}/propose-split`,
    {
      method: 'POST',
      json: payload,
      schema: expenseSchema,
    },
  );
}

export function voteSplit(
  houseId: string,
  expenseId: string,
  vote: SplitVote,
): Promise<Expense> {
  return request(
    `/api/houses/${enc(houseId)}/expenses/${enc(expenseId)}/vote-split`,
    {
      method: 'POST',
      json: { vote },
      schema: expenseSchema,
    },
  );
}

export function payExpense(
  houseId: string,
  expenseId: string,
): Promise<Expense> {
  return request(`/api/houses/${enc(houseId)}/expenses/${enc(expenseId)}/pay`, {
    method: 'PUT',
    schema: expenseSchema,
  });
}

export function confirmSplitReceived(
  houseId: string,
  expenseId: string,
  splitId: string,
): Promise<Expense> {
  return request(
    `/api/houses/${enc(houseId)}/expenses/${enc(expenseId)}/splits/${enc(splitId)}/confirm-received`,
    {
      method: 'PUT',
      schema: expenseSchema,
    },
  );
}

export function markSplitNotReceived(
  houseId: string,
  expenseId: string,
  splitId: string,
): Promise<Expense> {
  return request(
    `/api/houses/${enc(houseId)}/expenses/${enc(expenseId)}/splits/${enc(splitId)}/not-received`,
    {
      method: 'PUT',
      schema: expenseSchema,
    },
  );
}

export function updateExpenseRecurrence(
  houseId: string,
  expenseId: string,
  payload: UpdateRecurrencePayload,
): Promise<Expense> {
  return request(
    `/api/houses/${enc(houseId)}/expenses/${enc(expenseId)}/recurrence`,
    {
      method: 'PUT',
      json: payload,
      schema: expenseSchema,
    },
  );
}

/** Limite do comprovante no front (a API não impõe limite próprio). */
export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024;

/**
 * Baixa o comprovante como `Blob`. Não usa `request()` porque ele sempre
 * interpreta a resposta como JSON; aqui a API devolve
 * `application/octet-stream`. O access token vai só no header
 * `Authorization` (nunca na URL) e um 401 renova o token uma única vez,
 * como em `request()`.
 */
export interface ExpenseAttachmentFile {
  blob: Blob;
  /** Extensão deduzida dos primeiros bytes (`pdf`, `png`, `jpg`, `webp` ou `bin`). */
  extension: string;
}

export async function downloadExpenseAttachment(
  houseId: string,
  expenseId: string,
): Promise<ExpenseAttachmentFile> {
  const path = `/api/houses/${enc(houseId)}/expenses/${enc(expenseId)}/attachment`;
  const send = (token: string | null) => {
    const headers = new Headers({
      // JSON também: os erros (ex.: 404) vêm do GlobalExceptionHandler como JSON.
      Accept: 'application/octet-stream, application/json',
    });
    if (token) headers.set('Authorization', `Bearer ${token}`);
    return fetch(path, { headers, credentials: 'include' });
  };

  const sentToken = getAccessToken();
  let response = await send(sentToken);
  if (response.status === 401) {
    const current = getAccessToken();
    const nextToken =
      current && current !== sentToken ? current : await refreshAccessToken();
    if (nextToken) response = await send(nextToken);
  }

  if (!response.ok) {
    let code = `http_${response.status}`;
    try {
      const body: unknown = await response.json();
      const error = (body as { error?: unknown } | null)?.error;
      if (typeof error === 'string') code = error;
    } catch {
      // corpo vazio ou binário: mantém o código HTTP
    }
    throw new ApiError(response.status, code);
  }
  const bytes = new Uint8Array(await response.arrayBuffer());
  const extension = sniffAttachmentExtension(bytes);
  const blob = new Blob([bytes], {
    type: ATTACHMENT_MIME_BY_EXTENSION[extension] ?? 'application/octet-stream',
  });
  return { blob, extension };
}

const ATTACHMENT_MIME_BY_EXTENSION: Readonly<Record<string, string>> = Object.freeze(
  Object.assign(Object.create(null) as Record<string, string>, {
    pdf: 'application/pdf',
    png: 'image/png',
    jpg: 'image/jpeg',
    webp: 'image/webp',
  }),
);

/** Extensão a partir dos primeiros bytes (a API não guarda o tipo do arquivo). */
export function sniffAttachmentExtension(bytes: Uint8Array): string {
  const startsWith = (...sig: number[]) => sig.every((b, i) => bytes[i] === b);
  if (startsWith(0x25, 0x50, 0x44, 0x46)) return 'pdf';
  if (startsWith(0x89, 0x50, 0x4e, 0x47)) return 'png';
  if (startsWith(0xff, 0xd8, 0xff)) return 'jpg';
  if (
    startsWith(0x52, 0x49, 0x46, 0x46) &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'webp';
  }
  return 'bin';
}

// ---------------------------------------------------------------------------
// Hooks TanStack Query
// ---------------------------------------------------------------------------

export function useExpensesQuery(houseId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.expenses(houseId ?? ''),
    queryFn: () => fetchExpenses(houseId as string),
    enabled: Boolean(houseId),
  });
}

export function useExpenseSummaryQuery(houseId: string | null | undefined) {
  return useQuery({
    queryKey: queryKeys.expenseSummary(houseId ?? ''),
    queryFn: () => fetchExpenseSummary(houseId as string),
    enabled: Boolean(houseId),
  });
}

export function useCreateExpenseMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateExpensePayload) => createExpense(houseId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.expenseSummary(houseId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.dashboard(houseId),
      });
    },
  });
}

export function useUpdateExpenseMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      expenseId,
      payload,
    }: {
      expenseId: string;
      payload: UpdateExpensePayload;
    }) => updateExpense(houseId, expenseId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.expenseSummary(houseId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.dashboard(houseId),
      });
    },
  });
}

export function useDeleteExpenseMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (expenseId: string) => deleteExpense(houseId, expenseId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.expenseSummary(houseId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.dashboard(houseId),
      });
    },
  });
}

export function useProposeSplitMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      expenseId,
      payload,
    }: {
      expenseId: string;
      payload: ProposeSplitPayload;
    }) => proposeSplit(houseId, expenseId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.expenseSummary(houseId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.dashboard(houseId),
      });
    },
  });
}

export function useVoteSplitMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      expenseId,
      vote,
    }: {
      expenseId: string;
      vote: SplitVote;
    }) => voteSplit(houseId, expenseId, vote),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.expenseSummary(houseId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.dashboard(houseId),
      });
    },
  });
}

export function usePayExpenseMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (expenseId: string) => payExpense(houseId, expenseId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.expenseSummary(houseId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.dashboard(houseId),
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.points });
    },
  });
}

export function useConfirmReceivedMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      expenseId,
      splitId,
    }: {
      expenseId: string;
      splitId: string;
    }) => confirmSplitReceived(houseId, expenseId, splitId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.expenseSummary(houseId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.dashboard(houseId),
      });
    },
  });
}

export function useNotReceivedMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      expenseId,
      splitId,
    }: {
      expenseId: string;
      splitId: string;
    }) => markSplitNotReceived(houseId, expenseId, splitId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.expenseSummary(houseId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.dashboard(houseId),
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.points });
    },
  });
}

export function useUpdateRecurrenceMutation(houseId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      expenseId,
      payload,
    }: {
      expenseId: string;
      payload: UpdateRecurrencePayload;
    }) => updateExpenseRecurrence(houseId, expenseId, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.expenses(houseId) });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.expenseSummary(houseId),
      });
    },
  });
}
