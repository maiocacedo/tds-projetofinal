import { http, HttpResponse, type HttpHandler } from 'msw';
import {
  computeEqualSplitCents,
  createAmountsByUser,
  fromCents,
  getAmountForUser,
  isPaymentOnTime,
  toCents,
  todayIsoDate,
  type AmountsByUser,
  type Expense,
  type ExpenseSplit,
  type ExpenseSummary,
  type SplitMode,
  type SplitVote,
} from '../../api/expenses';
import { PERMISSIONS } from '../../api/me';
import {
  db,
  findMockUser,
  HOUSE_JABUTICABA_ID,
  MOCK_MORADOR_ID,
  type MockUser,
} from '../db';

interface MockExpenseRecord extends Expense {
  /** Votos na proposta pendente (`userId -> vote`). */
  votes: Record<string, SplitVote>;
  /** Ocorrência gerada por recorrência (não pode alterar recorrência). */
  generatedOccurrence?: boolean;
}

const apiError = (error: string, status: number) =>
  HttpResponse.json({ error }, { status });

function offsetIsoDate(daysOffset: number): string {
  const base = todayIsoDate();
  const [y, m, d] = base.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + daysOffset));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

const JSON_NUMBER_SOURCE = Symbol('jsonNumberSource');

interface JsonNumberToken {
  readonly [JSON_NUMBER_SOURCE]: string;
}

function isJsonNumberToken(value: unknown): value is JsonNumberToken {
  return (
    typeof value === 'object' &&
    value !== null &&
    JSON_NUMBER_SOURCE in value
  );
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' &&
    value !== null &&
    !Array.isArray(value) &&
    !isJsonNumberToken(value)
  );
}

function hasOwn(obj: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

type JsonParseReviverWithContext = (
  key: string,
  value: unknown,
  context?: { source?: string },
) => unknown;

const SUPPORTS_JSON_REVIVER_CONTEXT = (() => {
  let supported = false;
  (
    JSON.parse as (
      text: string,
      reviver: JsonParseReviverWithContext,
    ) => unknown
  )('1', (_key, value, context) => {
    void _key;
    if (typeof value === 'number' && context?.source === '1') {
      supported = true;
    }
    return value;
  });
  return supported;
})();

const RFC8259_NUMBER_RE = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/;

/**
 * Fallback lexical RFC 8259 para runtimes sem `JSON.parse(..., (k, v, ctx))`.
 * Preserva o lexema exato de cada token numérico sem passar por IEEE-754.
 */
function parseJsonLexicalFallback(rawText: string): unknown {
  let pos = 0;
  const len = rawText.length;

  const skipWs = () => {
    while (pos < len) {
      const ch = rawText.charCodeAt(pos);
      if (ch === 0x20 || ch === 0x09 || ch === 0x0a || ch === 0x0d) {
        pos += 1;
      } else {
        break;
      }
    }
  };

  const parseString = (): string => {
    const start = pos;
    pos += 1; // '"'
    while (pos < len) {
      const ch = rawText.charCodeAt(pos);
      if (ch === 0x22) {
        pos += 1;
        return JSON.parse(rawText.slice(start, pos)) as string;
      }
      if (ch === 0x5c) {
        pos += 2;
        continue;
      }
      if (ch < 0x20) {
        throw new SyntaxError('Unescaped control character in JSON string');
      }
      pos += 1;
    }
    throw new SyntaxError('Unterminated JSON string');
  };

  const parseNumber = (): JsonNumberToken => {
    const match = RFC8259_NUMBER_RE.exec(rawText.slice(pos));
    if (!match) {
      throw new SyntaxError('Invalid JSON number');
    }
    const lexeme = match[0];
    pos += lexeme.length;
    return { [JSON_NUMBER_SOURCE]: lexeme };
  };

  const parseArray = (): unknown[] => {
    pos += 1; // '['
    skipWs();
    const arr: unknown[] = [];
    if (pos < len && rawText.charCodeAt(pos) === 0x5d) {
      pos += 1;
      return arr;
    }
    for (;;) {
      arr.push(parseValue());
      skipWs();
      if (pos >= len) throw new SyntaxError('Unterminated JSON array');
      const ch = rawText.charCodeAt(pos);
      if (ch === 0x5d) {
        pos += 1;
        return arr;
      }
      if (ch !== 0x2c) {
        throw new SyntaxError('Expected "," or "]" in JSON array');
      }
      pos += 1;
    }
  };

  const parseObject = (): Record<string, unknown> => {
    pos += 1; // '{'
    skipWs();
    const obj: Record<string, unknown> = {};
    if (pos < len && rawText.charCodeAt(pos) === 0x7d) {
      pos += 1;
      return obj;
    }
    for (;;) {
      skipWs();
      if (pos >= len || rawText.charCodeAt(pos) !== 0x22) {
        throw new SyntaxError('Expected property name in JSON object');
      }
      const key = parseString();
      skipWs();
      if (pos >= len || rawText.charCodeAt(pos) !== 0x3a) {
        throw new SyntaxError('Expected ":" after property name');
      }
      pos += 1;
      const value = parseValue();
      Object.defineProperty(obj, key, {
        value,
        writable: true,
        enumerable: true,
        configurable: true,
      });
      skipWs();
      if (pos >= len) throw new SyntaxError('Unterminated JSON object');
      const ch = rawText.charCodeAt(pos);
      if (ch === 0x7d) {
        pos += 1;
        return obj;
      }
      if (ch !== 0x2c) {
        throw new SyntaxError('Expected "," or "}" in JSON object');
      }
      pos += 1;
    }
  };

  const parseValue = (): unknown => {
    skipWs();
    if (pos >= len) throw new SyntaxError('Unexpected end of JSON input');
    const ch = rawText.charCodeAt(pos);
    if (ch === 0x7b) return parseObject();
    if (ch === 0x5b) return parseArray();
    if (ch === 0x22) return parseString();
    if (ch === 0x74 && rawText.startsWith('true', pos)) {
      pos += 4;
      return true;
    }
    if (ch === 0x66 && rawText.startsWith('false', pos)) {
      pos += 5;
      return false;
    }
    if (ch === 0x6e && rawText.startsWith('null', pos)) {
      pos += 4;
      return null;
    }
    if (ch === 0x2d || (ch >= 0x30 && ch <= 0x39)) {
      return parseNumber();
    }
    throw new SyntaxError(`Unexpected token in JSON at position ${pos}`);
  };

  const result = parseValue();
  skipWs();
  if (pos !== len) {
    throw new SyntaxError('Unexpected trailing content in JSON');
  }
  return result;
}

/**
 * Faz parse do JSON bruto preservando o lexema exato (`source`) dos números
 * JSON (sem arredondamento IEEE-754 antes de chegar ao parser decimal exato).
 */
function parseJsonPreservingNumberSources(rawText: string): unknown {
  if (SUPPORTS_JSON_REVIVER_CONTEXT) {
    return (
      JSON.parse as (
        text: string,
        reviver: JsonParseReviverWithContext,
      ) => unknown
    )(rawText, (_key, value, context) => {
      void _key;
      if (typeof value === 'number' && typeof context?.source === 'string') {
        return { [JSON_NUMBER_SOURCE]: context.source };
      }
      return value;
    });
  }
  return parseJsonLexicalFallback(rawText);
}

interface ExactDecimal {
  negative: boolean;
  unscaled: bigint;
  scale: number;
}

const DECIMAL_LITERAL_RE =
  /^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))(?:[eE]([+-]?\d+))?$/;

/**
 * Converte um token numérico JSON exato (`JsonNumberToken`), `string` decimal
 * ou `number` finito para representação exata `{ negative, unscaled, scale }`
 * com `BigInt`, sem arredondamento prévio. Rejeita `null`, objetos, arrays,
 * booleanos e strings não numéricas.
 */
function parseSignedExactDecimal(value: unknown): ExactDecimal | null {
  let raw: string;
  if (isJsonNumberToken(value)) {
    raw = value[JSON_NUMBER_SOURCE];
  } else if (typeof value === 'string') {
    raw = value.trim();
    if (raw === '') return null;
  } else if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    raw = String(value);
  } else {
    return null;
  }

  if (raw.length > 1000) return null;

  const match = DECIMAL_LITERAL_RE.exec(raw);
  if (!match) return null;

  const sign = match[1];
  const intPart = match[2] ?? '';
  const fracPart = match[3] ?? match[4] ?? '';
  const expStr = match[5];

  const exp = expStr !== undefined ? Number(expStr) : 0;
  if (!Number.isInteger(exp) || Math.abs(exp) > 400) return null;

  const unscaledDigits = BigInt(`${intPart}${fracPart}`);
  if (unscaledDigits === 0n) {
    return { negative: false, unscaled: 0n, scale: 0 };
  }

  const rawScale = fracPart.length - exp;
  if (Math.abs(rawScale) > 400) return null;

  const negative = sign === '-';
  if (rawScale >= 0) {
    return { negative, unscaled: unscaledDigits, scale: rawScale };
  }
  return {
    negative,
    unscaled: unscaledDigits * 10n ** BigInt(-rawScale),
    scale: 0,
  };
}

/**
 * Converte um decimal não-negativo para centavos exatos, rejeitando qualquer
 * fração de centavo (como `ExpenseService.proposeCustomSplit` no modo VALOR).
 */
function convertExactDecimalToExactCents(dec: ExactDecimal): bigint | null {
  if (dec.negative) return null;
  if (dec.scale <= 2) {
    return dec.unscaled * 10n ** BigInt(2 - dec.scale);
  }
  const factor = 10n ** BigInt(dec.scale - 2);
  if (dec.unscaled % factor !== 0n) {
    return null;
  }
  return dec.unscaled / factor;
}

/**
 * Converte percentuais de proposta para centavos inteiros seguindo
 * `ExpenseService.proposeCustomSplit`: preserva precisão decimal exata com
 * `BigInt` na validação de tolerância `|soma - 100| <= 0,01`, arredonda cada
 * parcela para baixo (`RoundingMode.DOWN`) e fecha a diferença de centavos no
 * pagador (se tiver percentual > 0) ou no primeiro participante com
 * percentual > 0. Retorna `null` se a soma sair da tolerância, se houver valor
 * inválido/negativo, `userId` duplicado ou se o absorvedor ficar negativo.
 */
function convertProposalPercentagesToCents(
  totalCents: number,
  incoming: ReadonlyArray<{ userId: string; decimal: ExactDecimal }>,
  payerId: string | null,
): AmountsByUser | null {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) return null;

  const seenUserIds = new Set<string>();
  let maxScale = 2; // garante escala mínima 2 para representar tolerância 0.01 exatamente
  for (const item of incoming) {
    if (item.decimal.negative) return null;
    if (seenUserIds.has(item.userId)) return null;
    seenUserIds.add(item.userId);
    if (item.decimal.scale > maxScale) {
      maxScale = item.decimal.scale;
    }
  }

  const oneHundredScaled = 100n * 10n ** BigInt(maxScale);
  const toleranceScaled = 10n ** BigInt(maxScale - 2); // 0.01 em escala `maxScale`

  const scaledItems: bigint[] = [];
  let sumScaled = 0n;
  for (const item of incoming) {
    const dec = item.decimal;
    const scaled = dec.unscaled * 10n ** BigInt(maxScale - dec.scale);
    scaledItems.push(scaled);
    sumScaled += scaled;
  }

  const diffScaled =
    sumScaled >= oneHundredScaled
      ? sumScaled - oneHundredScaled
      : oneHundredScaled - sumScaled;
  if (diffScaled > toleranceScaled) {
    return null;
  }

  const totalBig = BigInt(totalCents);
  const calculatedCents: bigint[] = [];
  let sumConverted = 0n;
  for (const scaled of scaledItems) {
    const cents =
      scaled === 0n ? 0n : (totalBig * scaled) / oneHundredScaled;
    calculatedCents.push(cents);
    sumConverted += cents;
  }

  const remainder = totalBig - sumConverted;
  let absorber = -1;
  for (let i = 0; i < incoming.length; i += 1) {
    if (scaledItems[i] <= 0n) continue;
    if (incoming[i].userId === payerId) {
      absorber = i;
      break;
    }
    if (absorber < 0) {
      absorber = i;
    }
  }

  const result = createAmountsByUser();
  for (let i = 0; i < incoming.length; i += 1) {
    const finalCents =
      i === absorber ? calculatedCents[i] + remainder : calculatedCents[i];
    if (finalCents < 0n || finalCents > BigInt(Number.MAX_SAFE_INTEGER)) {
      return null;
    }
    result[incoming[i].userId] = Number(finalCents);
  }

  return result;
}

function nowUtcNoOffset(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, '');
}

function createInitialExpenses(): MockExpenseRecord[] {
  const paidStamp = '2026-11-25T15:30:00';
  return [
    {
      id: 'exp-gas',
      houseId: HOUSE_JABUTICABA_ID,
      title: 'Gás',
      totalAmount: 200,
      dueDate: offsetIsoDate(3),
      hasAttachment: false,
      splitType: 'EQUAL',
      paidBy: { id: 'user-carla', name: 'Carla Mendes' },
      createdById: 'user-carla',
      recurringDay: null,
      recurrenceActive: false,
      votes: {},
      splits: [
        {
          id: 'split-gas-carla',
          userId: 'user-carla',
          userName: 'Carla Mendes',
          amountDue: 100,
          proposedAmountDue: null,
          isPaid: true,
          paidAt: paidStamp,
          receivedConfirmedAt: paidStamp,
        },
        {
          id: 'split-gas-bruno',
          userId: MOCK_MORADOR_ID,
          userName: 'Bruno Lima',
          amountDue: 100,
          proposedAmountDue: null,
          isPaid: false,
          paidAt: null,
          receivedConfirmedAt: null,
        },
      ],
    },
    {
      id: 'exp-luz',
      houseId: HOUSE_JABUTICABA_ID,
      title: 'Conta de luz',
      totalAmount: 249.6,
      dueDate: offsetIsoDate(5),
      hasAttachment: true,
      splitType: 'EQUAL',
      paidBy: { id: MOCK_MORADOR_ID, name: 'Bruno Lima' },
      createdById: MOCK_MORADOR_ID,
      recurringDay: 10,
      recurrenceActive: true,
      votes: {},
      splits: [
        {
          id: 'split-luz-bruno',
          userId: MOCK_MORADOR_ID,
          userName: 'Bruno Lima',
          amountDue: 124.8,
          proposedAmountDue: null,
          isPaid: true,
          paidAt: paidStamp,
          receivedConfirmedAt: paidStamp,
        },
        {
          id: 'split-luz-carla',
          userId: 'user-carla',
          userName: 'Carla Mendes',
          amountDue: 124.8,
          proposedAmountDue: null,
          isPaid: true,
          paidAt: '2026-11-26T18:45:00',
          receivedConfirmedAt: null,
        },
      ],
    },
    {
      id: 'exp-aluguel',
      houseId: HOUSE_JABUTICABA_ID,
      title: 'Aluguel',
      totalAmount: 1700,
      dueDate: offsetIsoDate(10),
      hasAttachment: false,
      splitType: 'EQUAL',
      paidBy: { id: MOCK_MORADOR_ID, name: 'Bruno Lima' },
      createdById: MOCK_MORADOR_ID,
      recurringDay: 5,
      recurrenceActive: true,
      votes: {},
      splits: [
        {
          id: 'split-aluguel-bruno',
          userId: MOCK_MORADOR_ID,
          userName: 'Bruno Lima',
          amountDue: 850,
          proposedAmountDue: null,
          isPaid: true,
          paidAt: paidStamp,
          receivedConfirmedAt: paidStamp,
        },
        {
          id: 'split-aluguel-carla',
          userId: 'user-carla',
          userName: 'Carla Mendes',
          amountDue: 850,
          proposedAmountDue: null,
          isPaid: false,
          paidAt: null,
          receivedConfirmedAt: null,
        },
      ],
    },
    {
      id: 'exp-internet',
      houseId: HOUSE_JABUTICABA_ID,
      title: 'Internet',
      totalAmount: 120,
      dueDate: offsetIsoDate(7),
      hasAttachment: false,
      splitType: 'CUSTOM_PENDING',
      paidBy: { id: MOCK_MORADOR_ID, name: 'Bruno Lima' },
      createdById: MOCK_MORADOR_ID,
      recurringDay: null,
      recurrenceActive: false,
      // Carla já aprovou: o voto do Bruno fecha a votação (aprova ou rejeita).
      votes: { 'user-carla': 'APPROVE' },
      splits: [
        {
          id: 'split-internet-bruno',
          userId: MOCK_MORADOR_ID,
          userName: 'Bruno Lima',
          amountDue: 60,
          proposedAmountDue: 80,
          isPaid: true,
          paidAt: paidStamp,
          receivedConfirmedAt: paidStamp,
        },
        {
          id: 'split-internet-carla',
          userId: 'user-carla',
          userName: 'Carla Mendes',
          amountDue: 60,
          proposedAmountDue: 40,
          isPaid: false,
          paidAt: null,
          receivedConfirmedAt: null,
        },
      ],
    },
    {
      id: 'exp-condominio',
      houseId: HOUSE_JABUTICABA_ID,
      title: 'Condomínio',
      totalAmount: 300,
      dueDate: offsetIsoDate(12),
      hasAttachment: false,
      splitType: 'EQUAL',
      paidBy: { id: MOCK_MORADOR_ID, name: 'Bruno Lima' },
      createdById: MOCK_MORADOR_ID,
      recurringDay: null,
      recurrenceActive: false,
      generatedOccurrence: true,
      votes: {},
      splits: [
        {
          id: 'split-condominio-bruno',
          userId: MOCK_MORADOR_ID,
          userName: 'Bruno Lima',
          amountDue: 150,
          proposedAmountDue: null,
          isPaid: true,
          paidAt: paidStamp,
          receivedConfirmedAt: paidStamp,
        },
        {
          id: 'split-condominio-carla',
          userId: 'user-carla',
          userName: 'Carla Mendes',
          amountDue: 150,
          proposedAmountDue: null,
          isPaid: true,
          paidAt: paidStamp,
          receivedConfirmedAt: paidStamp,
        },
      ],
    },
  ];
}

let mockExpenses: MockExpenseRecord[] = createInitialExpenses();
let expenseSeq = 100;
const creditedSplitIds = new Set<string>(['split-luz-carla']);

/**
 * Comprovantes por `expenseId`, em Base64 puro. Fica fora do registro da
 * despesa para não vazar no JSON público (a API só expõe `hasAttachment`).
 */
const SEED_LUZ_ATTACHMENT = btoa('%PDF-1.4\n% boleto conta de luz (mock)\n');
const attachments = new Map<string, string>();

function seedAttachments(): void {
  attachments.clear();
  attachments.set('exp-luz', SEED_LUZ_ATTACHMENT);
}
seedAttachments();

export function resetExpensesMocks(): void {
  mockExpenses = createInitialExpenses();
  expenseSeq = 100;
  creditedSplitIds.clear();
  creditedSplitIds.add('split-luz-carla');
  seedAttachments();
}

/** Leitura somente-leitura das despesas da casa (usada pelo mock do dashboard). */
export function getMockExpensesForHouse(houseId: string): Expense[] {
  return mockExpenses
    .filter((e) => e.houseId === houseId)
    .map(toPublicExpense);
}

/** Igual ao `saveAttachmentToDisk` da API: aceita Base64 puro ou data URL. */
function normalizeAttachmentBase64(raw: string): string {
  const trimmed = raw.trim();
  const commaIndex = trimmed.indexOf(',');
  return trimmed.startsWith('data:') && commaIndex !== -1
    ? trimmed.slice(commaIndex + 1).trim()
    : trimmed;
}

function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function toPublicExpense(record: MockExpenseRecord): Expense {
  const { votes: _votes, generatedOccurrence: _gen, ...expense } = record;
  void _votes;
  void _gen;
  return structuredClone(expense);
}

function authenticateMember(
  request: Request,
  houseId: string,
): MockUser | Response {
  const auth = request.headers.get('Authorization');
  const user = findMockUser(db.session.userId);
  if (
    !db.session.accessToken ||
    auth !== `Bearer ${db.session.accessToken}` ||
    !user
  ) {
    return apiError('Authentication required', 401);
  }
  if (!user.permissions.includes(PERMISSIONS.MANAGE_EXPENSES)) {
    return apiError('Insufficient permission', 403);
  }
  if (user.houseId !== houseId) {
    return apiError('User does not belong to this house', 403);
  }
  return user;
}

function getHouseMembers(houseId: string) {
  const house = db.houses.find((h) => h.id === houseId);
  return house?.members ?? [];
}

function buildSummary(houseId: string, viewerId: string): ExpenseSummary {
  const houseExpenses = mockExpenses.filter((e) => e.houseId === houseId);
  const myDebtsMap = new Map<string, { creditorName: string; cents: number }>();
  const owedToMeMap = new Map<string, { debtorName: string; cents: number }>();
  const membersMap = new Map<
    string,
    { name: string; paidCount: number; totalCount: number; openCents: number }
  >();

  for (const m of getHouseMembers(houseId)) {
    membersMap.set(m.id, {
      name: m.name,
      paidCount: 0,
      totalCount: 0,
      openCents: 0,
    });
  }

  for (const expense of houseExpenses) {
    const payerId = expense.paidBy?.id ?? null;
    const payerName = expense.paidBy?.name ?? 'Morador';

    for (const split of expense.splits) {
      const amountCents = toCents(split.amountDue);
      const memberName =
        split.userName ??
        membersMap.get(split.userId)?.name ??
        findMockUser(split.userId)?.name ??
        'Ex-morador';

      const entry = membersMap.get(split.userId) ?? {
        name: memberName,
        paidCount: 0,
        totalCount: 0,
        openCents: 0,
      };
      if (amountCents > 0) {
        entry.totalCount += 1;
        if (split.isPaid) {
          entry.paidCount += 1;
        } else {
          entry.openCents += amountCents;
        }
      }
      membersMap.set(split.userId, entry);

      if (!split.isPaid && amountCents > 0 && payerId && split.userId !== payerId) {
        if (split.userId === viewerId) {
          const prev = myDebtsMap.get(payerId) ?? {
            creditorName: payerName,
            cents: 0,
          };
          prev.cents += amountCents;
          myDebtsMap.set(payerId, prev);
        }
        if (payerId === viewerId) {
          const prev = owedToMeMap.get(split.userId) ?? {
            debtorName: memberName,
            cents: 0,
          };
          prev.cents += amountCents;
          owedToMeMap.set(split.userId, prev);
        }
      }
    }
  }

  return {
    myDebts: Array.from(myDebtsMap.entries()).map(([creditorId, v]) => ({
      creditorId,
      creditorName: v.creditorName,
      amount: fromCents(v.cents),
    })),
    owedToMe: Array.from(owedToMeMap.entries()).map(([debtorId, v]) => ({
      debtorId,
      debtorName: v.debtorName,
      amount: fromCents(v.cents),
    })),
    members: Array.from(membersMap.entries()).map(([userId, v]) => ({
      userId,
      name: v.name,
      paidCount: v.paidCount,
      totalCount: v.totalCount,
      openAmount: fromCents(v.openCents),
    })),
  };
}

function validateRecurrenceFields(
  active: boolean | undefined,
  day: number | null | undefined,
): Response | null {
  if (day !== null && day !== undefined && (!Number.isInteger(day) || day < 1 || day > 31)) {
    return apiError('recurringDay must be between 1 and 31', 400);
  }
  if (active && (day === null || day === undefined)) {
    return apiError('recurringDay is required when recurrence is active', 400);
  }
  return null;
}

export const handlers: HttpHandler[] = [
  // 1. GET /api/houses/:houseId/expenses/summary (registrada antes de :expenseId)
  http.get('/api/houses/:houseId/expenses/summary', ({ request, params }) => {
    const houseId = String(params.houseId);
    const user = authenticateMember(request, houseId);
    if (user instanceof Response) return user;
    return HttpResponse.json(buildSummary(houseId, user.id));
  }),

  // 2. GET /api/houses/:houseId/expenses
  http.get('/api/houses/:houseId/expenses', ({ request, params }) => {
    const houseId = String(params.houseId);
    const user = authenticateMember(request, houseId);
    if (user instanceof Response) return user;
    const list = mockExpenses
      .filter((e) => e.houseId === houseId)
      .map(toPublicExpense);
    return HttpResponse.json(list);
  }),

  // 3. POST /api/houses/:houseId/expenses
  http.post('/api/houses/:houseId/expenses', async ({ request, params }) => {
    const houseId = String(params.houseId);
    const user = authenticateMember(request, houseId);
    if (user instanceof Response) return user;

    const body = (await request.json()) as {
      title?: string;
      totalAmount?: number;
      dueDate?: string;
      paidById?: string;
      recurringDay?: number | null;
      recurrenceActive?: boolean;
      attachmentBase64?: string | null;
    };

    const totalAmount = Number(body.totalAmount ?? 0);
    if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
      return apiError('Expense total amount must be greater than zero', 400);
    }

    const members = getHouseMembers(houseId);
    const paidById = body.paidById ?? user.id;
    const payer = members.find((m) => m.id === paidById);
    if (!payer) {
      return apiError('payer must be a current house member', 400);
    }

    const recurrenceActive = Boolean(body.recurrenceActive);
    const recurringDay = body.recurringDay ?? null;
    const recurrenceError = validateRecurrenceFields(
      recurrenceActive,
      recurringDay,
    );
    if (recurrenceError) return recurrenceError;

    expenseSeq += 1;
    const expenseId = `exp-${expenseSeq}`;
    const now = nowUtcNoOffset();
    const totalCents = toCents(totalAmount);
    const splitCents = computeEqualSplitCents(
      totalCents,
      members.map((m) => m.id),
      payer.id,
    );

    const splits: ExpenseSplit[] = members.map((member) => {
      const isPayer = member.id === payer.id;
      return {
        id: `split-${expenseSeq}-${member.id}`,
        userId: member.id,
        userName: member.name,
        amountDue: fromCents(getAmountForUser(splitCents, member.id) ?? 0),
        proposedAmountDue: null,
        isPaid: isPayer,
        paidAt: isPayer ? now : null,
        receivedConfirmedAt: isPayer ? now : null,
      };
    });

    const created: MockExpenseRecord = {
      id: expenseId,
      houseId,
      title: String(body.title ?? '').trim() || 'Despesa',
      totalAmount: fromCents(totalCents),
      dueDate: body.dueDate ?? todayIsoDate(),
      hasAttachment: false,
      splitType: 'EQUAL',
      splits,
      paidBy: { id: payer.id, name: payer.name },
      createdById: user.id,
      recurringDay,
      recurrenceActive,
      votes: {},
    };

    const rawAttachment =
      typeof body.attachmentBase64 === 'string' ? body.attachmentBase64 : '';
    if (rawAttachment.trim() !== '') {
      attachments.set(expenseId, normalizeAttachmentBase64(rawAttachment));
      created.hasAttachment = true;
    }

    mockExpenses.push(created);
    return HttpResponse.json(toPublicExpense(created), { status: 201 });
  }),

  // 3b. GET /api/houses/:houseId/expenses/:expenseId/attachment (octet-stream)
  http.get(
    '/api/houses/:houseId/expenses/:expenseId/attachment',
    ({ request, params }) => {
      const houseId = String(params.houseId);
      const expenseId = String(params.expenseId);
      const user = authenticateMember(request, houseId);
      if (user instanceof Response) return user;

      const expense = mockExpenses.find(
        (e) => e.houseId === houseId && e.id === expenseId,
      );
      if (!expense) return apiError('expense not found', 404);
      const stored = attachments.get(expenseId);
      if (!expense.hasAttachment || stored === undefined) {
        return apiError('Attachment not found', 404);
      }
      let bytes: Uint8Array;
      try {
        bytes = base64ToBytes(stored);
      } catch {
        bytes = new TextEncoder().encode(stored);
      }
      return new HttpResponse(bytes, {
        status: 200,
        headers: { 'Content-Type': 'application/octet-stream' },
      });
    },
  ),

  // 4. PUT /api/houses/:houseId/expenses/:expenseId
  http.put(
    '/api/houses/:houseId/expenses/:expenseId',
    async ({ request, params }) => {
      const houseId = String(params.houseId);
      const expenseId = String(params.expenseId);
      const user = authenticateMember(request, houseId);
      if (user instanceof Response) return user;

      const expense = mockExpenses.find(
        (e) => e.houseId === houseId && e.id === expenseId,
      );
      if (!expense) return apiError('expense not found', 404);

      const canModify =
        expense.createdById === user.id ||
        (expense.createdById === null && user.isHouseAdmin === true);
      if (!canModify) {
        return apiError('only the creator can modify this expense', 403);
      }

      const body = (await request.json()) as {
        title?: string;
        totalAmount?: number;
        dueDate?: string;
        paidById?: string;
        recurringDay?: number | null;
        recurrenceActive?: boolean;
      };

      const payerIdBefore = expense.paidBy?.id ?? null;
      const hasOthersPaid = expense.splits.some(
        (s) => s.isPaid && s.amountDue > 0 && s.userId !== payerIdBefore,
      );
      if (hasOthersPaid) {
        return apiError('expense already has payments', 409);
      }

      if (expense.generatedOccurrence && body.recurrenceActive === true) {
        return apiError(
          'cannot change recurrence of a generated occurrence',
          409,
        );
      }

      const totalAmount = Number(body.totalAmount ?? expense.totalAmount);
      if (!Number.isFinite(totalAmount) || totalAmount <= 0) {
        return apiError('Expense total amount must be greater than zero', 400);
      }

      const members = getHouseMembers(houseId);
      const nextPayerId = body.paidById ?? expense.paidBy?.id ?? user.id;
      const payer = members.find((m) => m.id === nextPayerId);
      if (!payer) {
        return apiError('payer must be a current house member', 400);
      }

      const nextActive =
        body.recurrenceActive !== undefined
          ? body.recurrenceActive
          : expense.recurrenceActive;
      const nextDay =
        body.recurringDay !== undefined
          ? body.recurringDay
          : expense.recurringDay;
      const recurrenceError = validateRecurrenceFields(nextActive, nextDay);
      if (recurrenceError) return recurrenceError;

      const totalCents = toCents(totalAmount);
      const totalChanged = totalCents !== toCents(expense.totalAmount);
      const payerChanged = payer.id !== payerIdBefore;
      if (
        payerChanged &&
        !expense.splits.some((s) => s.userId === payer.id)
      ) {
        return apiError('payer must be part of this expense split', 400);
      }

      expense.title = body.title?.trim() || expense.title;
      expense.totalAmount = fromCents(totalCents);
      expense.dueDate = body.dueDate ?? expense.dueDate;
      expense.paidBy = { id: payer.id, name: payer.name };
      expense.recurrenceActive = nextActive;
      expense.recurringDay = nextDay;

      const customSplit = expense.splitType !== 'EQUAL';
      const recomputeShares =
        expense.splits.length > 0 &&
        (totalChanged || (payerChanged && !customSplit));
      if (recomputeShares) {
        if (customSplit) {
          expense.splitType = 'EQUAL';
          expense.votes = {};
        }
        const splitCents = computeEqualSplitCents(
          totalCents,
          expense.splits.map((s) => s.userId).sort(),
          payer.id,
        );
        expense.splits = expense.splits.map((s) => ({
          ...s,
          amountDue: fromCents(getAmountForUser(splitCents, s.userId) ?? 0),
          proposedAmountDue: null,
        }));
      }
      if (totalChanged || payerChanged) {
        const now = nowUtcNoOffset();
        expense.splits = expense.splits.map((s) => {
          if (s.userId === payer.id) {
            if (s.isPaid) return s;
            return {
              ...s,
              isPaid: true,
              paidAt: now,
              receivedConfirmedAt: now,
            };
          }
          return {
            ...s,
            isPaid: false,
            paidAt: null,
            receivedConfirmedAt: null,
          };
        });
      }

      return HttpResponse.json(toPublicExpense(expense));
    },
  ),

  // 5. DELETE /api/houses/:houseId/expenses/:expenseId
  http.delete(
    '/api/houses/:houseId/expenses/:expenseId',
    ({ request, params }) => {
      const houseId = String(params.houseId);
      const expenseId = String(params.expenseId);
      const user = authenticateMember(request, houseId);
      if (user instanceof Response) return user;

      const index = mockExpenses.findIndex(
        (e) => e.houseId === houseId && e.id === expenseId,
      );
      if (index === -1) return apiError('expense not found', 404);
      const expense = mockExpenses[index];

      const canModify =
        expense.createdById === user.id ||
        (expense.createdById === null && user.isHouseAdmin === true);
      if (!canModify) {
        return apiError('only the creator can modify this expense', 403);
      }

      const payerId = expense.paidBy?.id ?? null;
      const hasOthersPaid = expense.splits.some(
        (s) => s.isPaid && s.amountDue > 0 && s.userId !== payerId,
      );
      if (hasOthersPaid) {
        return apiError('expense already has payments', 409);
      }

      mockExpenses.splice(index, 1);
      attachments.delete(expenseId);
      return new HttpResponse(null, { status: 204 });
    },
  ),

  // 6. POST /api/houses/:houseId/expenses/:expenseId/propose-split
  http.post(
    '/api/houses/:houseId/expenses/:expenseId/propose-split',
    async ({ request, params }) => {
      const houseId = String(params.houseId);
      const expenseId = String(params.expenseId);
      const user = authenticateMember(request, houseId);
      if (user instanceof Response) return user;

      const expense = mockExpenses.find(
        (e) => e.houseId === houseId && e.id === expenseId,
      );
      if (!expense) return apiError('expense not found', 404);

      const rawText = await request.text();
      let parsedBody: unknown;
      try {
        parsedBody = parseJsonPreservingNumberSources(rawText);
      } catch {
        return apiError('Malformed or invalid request body', 400);
      }

      if (!isPlainObject(parsedBody)) {
        return apiError('Malformed or invalid request body', 400);
      }

      const rawSplits = hasOwn(parsedBody, 'splits')
        ? parsedBody.splits
        : hasOwn(parsedBody, 'divisoes')
          ? parsedBody.divisoes
          : undefined;

      if (rawSplits === undefined || rawSplits === null) {
        return apiError('Split items are required', 400);
      }
      if (!Array.isArray(rawSplits)) {
        return apiError('Malformed or invalid request body', 400);
      }
      if (rawSplits.length === 0) {
        return apiError('Split items are required', 400);
      }

      const rawSplitMode = hasOwn(parsedBody, 'splitMode')
        ? parsedBody.splitMode
        : hasOwn(parsedBody, 'tipoDivisao')
          ? parsedBody.tipoDivisao
          : undefined;
      if (
        rawSplitMode !== undefined &&
        rawSplitMode !== null &&
        typeof rawSplitMode !== 'string'
      ) {
        return apiError('Malformed or invalid request body', 400);
      }

      const seenUserIds = new Set<string>();
      const incoming: Array<{ userId: string; decimal: ExactDecimal }> = [];

      for (const rawItem of rawSplits) {
        if (!isPlainObject(rawItem)) {
          return apiError('Malformed or invalid request body', 400);
        }

        const rawUserId = hasOwn(rawItem, 'userId')
          ? rawItem.userId
          : hasOwn(rawItem, 'usuarioId')
            ? rawItem.usuarioId
            : undefined;

        const rawValue = hasOwn(rawItem, 'amountOrPercentage')
          ? rawItem.amountOrPercentage
          : hasOwn(rawItem, 'valorOuPorcentagem')
            ? rawItem.valorOuPorcentagem
            : hasOwn(rawItem, 'amount')
              ? rawItem.amount
              : hasOwn(rawItem, 'percentage')
                ? rawItem.percentage
                : undefined;

        if (
          rawUserId !== undefined &&
          rawUserId !== null &&
          typeof rawUserId !== 'string'
        ) {
          return apiError('Malformed or invalid request body', 400);
        }

        const itemUserId = typeof rawUserId === 'string' ? rawUserId : null;
        const isMissingValue =
          rawValue === undefined ||
          rawValue === null ||
          (typeof rawValue === 'string' && rawValue.trim() === '');

        if (!itemUserId || itemUserId.trim() === '' || isMissingValue) {
          return apiError(
            'Each split item must have userId and amountOrPercentage',
            400,
          );
        }

        const decimal = parseSignedExactDecimal(rawValue);
        if (!decimal) {
          return apiError(
            "Invalid value for field 'amountOrPercentage'",
            400,
          );
        }

        if (decimal.negative) {
          return apiError('Split values cannot be negative', 400);
        }

        if (seenUserIds.has(itemUserId)) {
          return apiError(
            `Duplicate userId in split proposal: ${itemUserId}`,
            400,
          );
        }
        seenUserIds.add(itemUserId);
        incoming.push({ userId: itemUserId, decimal });
      }

      const normalizedMode =
        typeof rawSplitMode === 'string'
          ? rawSplitMode.trim().toUpperCase()
          : null;
      const mode: SplitMode =
        normalizedMode === 'PERCENTAGE' || normalizedMode === 'PORCENTAGEM'
          ? 'PERCENTAGE'
          : 'AMOUNT';

      const payerId = expense.paidBy?.id ?? null;

      const totalCents = toCents(expense.totalAmount);
      let proposedCentsByUser = createAmountsByUser();

      if (mode === 'PERCENTAGE') {
        const converted = convertProposalPercentagesToCents(
          totalCents,
          incoming,
          payerId,
        );
        if (!converted) {
          return apiError('split must add up to the total', 400);
        }
        proposedCentsByUser = converted;
      } else {
        let sumCents = 0n;
        for (const item of incoming) {
          const cents = convertExactDecimalToExactCents(item.decimal);
          if (cents === null || cents > BigInt(Number.MAX_SAFE_INTEGER)) {
            return apiError('split must add up to the total', 400);
          }
          proposedCentsByUser[item.userId] = Number(cents);
          sumCents += cents;
        }
        if (sumCents !== BigInt(totalCents)) {
          return apiError('split must add up to the total', 400);
        }
      }

      const existingSplitUserIds = new Set(
        expense.splits.map((s) => s.userId),
      );
      for (const item of incoming) {
        if (!existingSplitUserIds.has(item.userId)) {
          return apiError(
            `User does not belong to this expense split: ${item.userId}`,
            400,
          );
        }
      }

      expense.splitType = 'CUSTOM_PENDING';
      expense.votes = {};
      expense.splits = expense.splits.map((s) => ({
        ...s,
        proposedAmountDue: fromCents(
          getAmountForUser(proposedCentsByUser, s.userId) ?? 0,
        ),
      }));

      return HttpResponse.json(toPublicExpense(expense));
    },
  ),

  // 7. POST /api/houses/:houseId/expenses/:expenseId/vote-split
  http.post(
    '/api/houses/:houseId/expenses/:expenseId/vote-split',
    async ({ request, params }) => {
      const houseId = String(params.houseId);
      const expenseId = String(params.expenseId);
      const user = authenticateMember(request, houseId);
      if (user instanceof Response) return user;

      const expense = mockExpenses.find(
        (e) => e.houseId === houseId && e.id === expenseId,
      );
      if (!expense) return apiError('expense not found', 404);

      const body = (await request.json()) as { vote?: SplitVote | null };
      if (body.vote !== 'APPROVE' && body.vote !== 'REJECT') {
        return apiError('Vote cannot be null', 400);
      }

      if (expense.splitType !== 'CUSTOM_PENDING') {
        return apiError('No custom split pending approval', 400);
      }

      expense.votes[user.id] = body.vote;
      const house = db.houses.find((h) => h.id === houseId);
      const totalVoters = Math.max(1, house?.members.length ?? 1);
      const approvals = Object.values(expense.votes).filter(
        (v) => v === 'APPROVE',
      ).length;
      const rejections = Object.values(expense.votes).filter(
        (v) => v === 'REJECT',
      ).length;
      const requiredApprovals =
        house?.votingRule === 'UNANIMITY'
          ? totalVoters
          : Math.floor(totalVoters / 2) + 1;

      if (approvals >= requiredApprovals) {
        expense.splitType = 'CUSTOM_APPROVED';
        expense.splits = expense.splits.map((s) => ({
          ...s,
          amountDue:
            s.proposedAmountDue !== null ? s.proposedAmountDue : s.amountDue,
          proposedAmountDue: null,
        }));
        expense.votes = {};
      } else if (totalVoters - rejections < requiredApprovals) {
        expense.splitType = 'EQUAL';
        expense.splits = expense.splits.map((s) => ({
          ...s,
          proposedAmountDue: null,
        }));
        expense.votes = {};
      }

      return HttpResponse.json(toPublicExpense(expense));
    },
  ),

  // 8. PUT /api/houses/:houseId/expenses/:expenseId/pay
  http.put(
    '/api/houses/:houseId/expenses/:expenseId/pay',
    ({ request, params }) => {
      const houseId = String(params.houseId);
      const expenseId = String(params.expenseId);
      const user = authenticateMember(request, houseId);
      if (user instanceof Response) return user;

      const expense = mockExpenses.find(
        (e) => e.houseId === houseId && e.id === expenseId,
      );
      if (!expense) return apiError('expense not found', 404);

      const split = expense.splits.find((s) => s.userId === user.id);
      if (!split) return apiError('split not found', 404);
      if (split.amountDue <= 0) {
        return apiError('split has nothing to pay', 400);
      }

      if (!split.isPaid) {
        const now = nowUtcNoOffset();
        split.isPaid = true;
        split.paidAt = now;
        if (expense.paidBy?.id === user.id) {
          split.receivedConfirmedAt = now;
        } else if (
          isPaymentOnTime(expense.dueDate) &&
          !creditedSplitIds.has(split.id)
        ) {
          creditedSplitIds.add(split.id);
          user.points.total += 10;
          user.points.thisMonth += 10;
        }
      }

      return HttpResponse.json(toPublicExpense(expense));
    },
  ),

  // 9. PUT /api/houses/:houseId/expenses/:expenseId/splits/:splitId/confirm-received
  http.put(
    '/api/houses/:houseId/expenses/:expenseId/splits/:splitId/confirm-received',
    ({ request, params }) => {
      const houseId = String(params.houseId);
      const expenseId = String(params.expenseId);
      const splitId = String(params.splitId);
      const user = authenticateMember(request, houseId);
      if (user instanceof Response) return user;

      const expense = mockExpenses.find(
        (e) => e.houseId === houseId && e.id === expenseId,
      );
      if (!expense) return apiError('expense not found', 404);

      if (expense.paidBy?.id !== user.id) {
        return apiError('only the payer can confirm payment', 403);
      }

      const split = expense.splits.find((s) => s.id === splitId);
      if (!split) return apiError('split not found', 404);
      if (!split.isPaid) {
        return apiError('split is not marked as paid', 400);
      }

      split.receivedConfirmedAt = nowUtcNoOffset();
      return HttpResponse.json(toPublicExpense(expense));
    },
  ),

  // 10. PUT /api/houses/:houseId/expenses/:expenseId/splits/:splitId/not-received
  http.put(
    '/api/houses/:houseId/expenses/:expenseId/splits/:splitId/not-received',
    ({ request, params }) => {
      const houseId = String(params.houseId);
      const expenseId = String(params.expenseId);
      const splitId = String(params.splitId);
      const user = authenticateMember(request, houseId);
      if (user instanceof Response) return user;

      const expense = mockExpenses.find(
        (e) => e.houseId === houseId && e.id === expenseId,
      );
      if (!expense) return apiError('expense not found', 404);

      if (expense.paidBy?.id !== user.id) {
        return apiError('only the payer can confirm payment', 403);
      }

      const split = expense.splits.find((s) => s.id === splitId);
      if (!split) return apiError('split not found', 404);
      if (split.userId === expense.paidBy.id) {
        return apiError("the payer's own share cannot be reopened", 400);
      }
      if (!split.isPaid) {
        return apiError('split is not marked as paid', 400);
      }

      split.isPaid = false;
      split.paidAt = null;
      split.receivedConfirmedAt = null;

      if (creditedSplitIds.has(split.id)) {
        creditedSplitIds.delete(split.id);
        const debtor = findMockUser(split.userId);
        if (debtor) {
          debtor.points.total = Math.max(0, debtor.points.total - 10);
          debtor.points.thisMonth = Math.max(0, debtor.points.thisMonth - 10);
        }
      }

      return HttpResponse.json(toPublicExpense(expense));
    },
  ),

  // 11. PUT /api/houses/:houseId/expenses/:expenseId/recurrence
  http.put(
    '/api/houses/:houseId/expenses/:expenseId/recurrence',
    async ({ request, params }) => {
      const houseId = String(params.houseId);
      const expenseId = String(params.expenseId);
      const user = authenticateMember(request, houseId);
      if (user instanceof Response) return user;

      const expense = mockExpenses.find(
        (e) => e.houseId === houseId && e.id === expenseId,
      );
      if (!expense) return apiError('expense not found', 404);

      const canManage =
        expense.createdById === user.id || user.isHouseAdmin === true;
      if (!canManage) {
        return apiError(
          'only the creator or a house admin can change the recurrence',
          403,
        );
      }

      if (expense.generatedOccurrence) {
        return apiError(
          'cannot change recurrence of a generated occurrence',
          409,
        );
      }

      const body = (await request.json()) as {
        active?: boolean;
        day?: number | null;
      };
      if (typeof body.active !== 'boolean') {
        return apiError('active is required', 400);
      }

      const nextDay = body.active
        ? (body.day ?? null)
        : body.day !== undefined
          ? body.day
          : expense.recurringDay;
      const recurrenceError = validateRecurrenceFields(body.active, nextDay);
      if (recurrenceError) return recurrenceError;

      expense.recurrenceActive = body.active;
      expense.recurringDay = nextDay ?? null;

      return HttpResponse.json(toPublicExpense(expense));
    },
  ),
];
