import { http, HttpResponse, type HttpHandler } from 'msw';
import {
  isWithinUnpurchaseWindow,
  parseUtcDateTime,
  type GroceryResponse,
} from '../../api/groceries';
import type { House } from '../../api/houses';
import { PERMISSIONS } from '../../api/me';
import type { UserRef } from '../../api/types';
import { db, findMockUser, HOUSE_JABUTICABA_ID, MOCK_MORADOR_ID, type MockUser } from '../db';

export interface MockGroceryRecord {
  id: string;
  houseId: string;
  itemName: string;
  quantity: number;
  assigneeId: string | null;
  previousAssigneeId: string | null;
  isPurchased: boolean;
  createdById: string | null;
  purchasedById: string | null;
  purchasedAt: string | null;
  creditedFivePoints?: boolean;
}

const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const CARLA_ID = 'user-carla';

function toUtcLocalDateTime(date: Date): string {
  return date.toISOString().replace('Z', '');
}

function buildSeedGroceries(): MockGroceryRecord[] {
  const oneDayAgo = toUtcLocalDateTime(new Date(Date.now() - 24 * 60 * 60 * 1000));
  const tenDaysAgo = toUtcLocalDateTime(new Date(Date.now() - 10 * 24 * 60 * 60 * 1000));

  return [
    {
      id: 'groc-detergente',
      houseId: HOUSE_JABUTICABA_ID,
      itemName: 'Detergente',
      quantity: 3,
      assigneeId: null,
      previousAssigneeId: null,
      isPurchased: false,
      createdById: CARLA_ID,
      purchasedById: null,
      purchasedAt: null,
    },
    {
      id: 'groc-papel',
      houseId: HOUSE_JABUTICABA_ID,
      itemName: 'Papel higiênico 12 rolos',
      quantity: 1,
      assigneeId: null,
      previousAssigneeId: null,
      isPurchased: false,
      createdById: MOCK_MORADOR_ID,
      purchasedById: null,
      purchasedAt: null,
    },
    {
      id: 'groc-ovos',
      houseId: HOUSE_JABUTICABA_ID,
      itemName: 'Ovos (dúzia)',
      quantity: 2,
      assigneeId: MOCK_MORADOR_ID,
      previousAssigneeId: null,
      isPurchased: false,
      createdById: CARLA_ID,
      purchasedById: null,
      purchasedAt: null,
    },
    {
      id: 'groc-cafe',
      houseId: HOUSE_JABUTICABA_ID,
      itemName: 'Café 500 g',
      quantity: 2,
      assigneeId: CARLA_ID,
      previousAssigneeId: null,
      isPurchased: false,
      createdById: CARLA_ID,
      purchasedById: null,
      purchasedAt: null,
    },
    {
      id: 'groc-arroz',
      houseId: HOUSE_JABUTICABA_ID,
      itemName: 'Arroz 5 kg',
      quantity: 1,
      assigneeId: CARLA_ID,
      previousAssigneeId: null,
      isPurchased: true,
      createdById: MOCK_MORADOR_ID,
      purchasedById: CARLA_ID,
      purchasedAt: oneDayAgo,
    },
    {
      id: 'groc-antigo',
      houseId: HOUSE_JABUTICABA_ID,
      itemName: 'Item antigo (>7 dias)',
      quantity: 1,
      assigneeId: CARLA_ID,
      previousAssigneeId: null,
      isPurchased: true,
      createdById: MOCK_MORADOR_ID,
      purchasedById: CARLA_ID,
      purchasedAt: tenDaysAgo,
    },
  ];
}

let groceryStore: MockGroceryRecord[] = buildSeedGroceries();
let nextSeq = 1;

export function resetGroceriesMocks(customItems?: MockGroceryRecord[]): void {
  groceryStore = customItems ? structuredClone(customItems) : buildSeedGroceries();
  nextSeq = 1;
}

/** Leitura somente-leitura dos itens não comprados da casa (usada pelo mock do dashboard). */
export function getMockPendingGroceriesForHouse(houseId: string): GroceryResponse[] {
  const house = db.houses.find((h) => h.id === houseId);
  if (!house) return [];
  return groceryStore
    .filter((item) => item.houseId === houseId && !item.isPurchased)
    .map((item) => toGroceryResponse(house, item));
}

function apiError(error: string, status: number) {
  return HttpResponse.json({ error }, { status });
}

function requireAuthorizedMember(
  request: Request,
  houseId: string,
): { user: MockUser; house: House } | Response {
  const auth = request.headers.get('Authorization');
  const user = findMockUser(db.session.userId);
  if (!db.session.accessToken || auth !== `Bearer ${db.session.accessToken}` || !user) {
    return apiError('Authentication required', 401);
  }
  if (!user.permissions.includes(PERMISSIONS.MANAGE_GROCERIES)) {
    return apiError('Insufficient permission', 403);
  }
  const house = db.houses.find((h) => h.id === houseId);
  if (!house) {
    return apiError('house not found', 404);
  }
  if (user.houseId !== houseId) {
    return apiError('User does not belong to this house', 403);
  }
  return { user, house };
}

function resolveUserRef(house: House, userId: string | null): UserRef | null {
  if (!userId) return null;
  const member = house.members.find((m) => m.id === userId);
  if (member) return { id: member.id, name: member.name };
  const user = findMockUser(userId);
  if (user) return { id: user.id, name: user.name };
  return null;
}

function toGroceryResponse(house: House, item: MockGroceryRecord): GroceryResponse {
  return {
    id: item.id,
    houseId: item.houseId,
    itemName: item.itemName,
    quantity: item.quantity,
    assigneeId: item.assigneeId,
    isPurchased: item.isPurchased,
    createdById: item.createdById,
    purchasedById: item.purchasedById,
    createdBy: resolveUserRef(house, item.createdById),
    assignee: resolveUserRef(house, item.assigneeId),
    purchasedBy: resolveUserRef(house, item.purchasedById),
    purchasedAt: item.purchasedAt,
  };
}

function findItemInHouse(houseId: string, itemId: string): MockGroceryRecord | undefined {
  return groceryStore.find((item) => item.id === itemId && item.houseId === houseId);
}

export const handlers: HttpHandler[] = [
  http.get('/api/houses/:houseId/groceries', ({ request, params }) => {
    const houseId = String(params.houseId);
    const ctx = requireAuthorizedMember(request, houseId);
    if (ctx instanceof Response) return ctx;

    const cutoffMs = Date.now() - SEVEN_DAYS_MS;
    const items = groceryStore
      .filter((item) => item.houseId === houseId)
      .filter((item) => {
        if (!item.isPurchased) return true;
        const purchasedDate = parseUtcDateTime(item.purchasedAt);
        return purchasedDate !== null && purchasedDate.getTime() >= cutoffMs;
      })
      .map((item) => toGroceryResponse(ctx.house, item));

    return HttpResponse.json(items);
  }),

  http.post('/api/houses/:houseId/groceries', async ({ request, params }) => {
    const houseId = String(params.houseId);
    const ctx = requireAuthorizedMember(request, houseId);
    if (ctx instanceof Response) return ctx;

    const body = (await request.json().catch(() => null)) as {
      itemName?: unknown;
      quantity?: unknown;
    } | null;
    const itemName = typeof body?.itemName === 'string' ? body.itemName.trim() : '';
    if (!itemName) {
      return apiError('Grocery item name is required', 400);
    }
    const rawQty = body?.quantity ?? 1;
    const quantity = typeof rawQty === 'number' ? Math.trunc(rawQty) : Number(rawQty);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return apiError('Grocery item quantity must be greater than zero', 400);
    }

    const created: MockGroceryRecord = {
      id: `groc-new-${nextSeq++}`,
      houseId,
      itemName,
      quantity,
      assigneeId: null,
      previousAssigneeId: null,
      isPurchased: false,
      createdById: ctx.user.id,
      purchasedById: null,
      purchasedAt: null,
    };
    groceryStore = [created, ...groceryStore];
    return HttpResponse.json(toGroceryResponse(ctx.house, created), { status: 201 });
  }),

  http.put('/api/houses/:houseId/groceries/:itemId', async ({ request, params }) => {
    const houseId = String(params.houseId);
    const itemId = String(params.itemId);
    const ctx = requireAuthorizedMember(request, houseId);
    if (ctx instanceof Response) return ctx;

    const item = findItemInHouse(houseId, itemId);
    if (!item) return apiError('Grocery item not found', 404);
    if (item.isPurchased) return apiError('item already purchased', 409);

    const body = (await request.json().catch(() => null)) as {
      itemName?: unknown;
      quantity?: unknown;
    } | null;
    const itemName = typeof body?.itemName === 'string' ? body.itemName.trim() : '';
    if (!itemName) {
      return apiError('Grocery item name is required', 400);
    }
    const rawQty = body?.quantity ?? item.quantity;
    const quantity = typeof rawQty === 'number' ? Math.trunc(rawQty) : Number(rawQty);
    if (!Number.isFinite(quantity) || quantity <= 0) {
      return apiError('Grocery item quantity must be greater than zero', 400);
    }

    item.itemName = itemName;
    item.quantity = quantity;
    return HttpResponse.json(toGroceryResponse(ctx.house, item));
  }),

  http.delete('/api/houses/:houseId/groceries/:itemId', ({ request, params }) => {
    const houseId = String(params.houseId);
    const itemId = String(params.itemId);
    const ctx = requireAuthorizedMember(request, houseId);
    if (ctx instanceof Response) return ctx;

    const item = findItemInHouse(houseId, itemId);
    if (!item) return apiError('Grocery item not found', 404);
    if (item.isPurchased) return apiError('item already purchased', 409);

    groceryStore = groceryStore.filter((entry) => entry.id !== item.id);
    return new HttpResponse(null, { status: 204 });
  }),

  http.put('/api/houses/:houseId/groceries/:itemId/assign', ({ request, params }) => {
    const houseId = String(params.houseId);
    const itemId = String(params.itemId);
    const ctx = requireAuthorizedMember(request, houseId);
    if (ctx instanceof Response) return ctx;

    const item = findItemInHouse(houseId, itemId);
    if (!item) return apiError('Grocery item not found', 404);
    if (item.isPurchased) return apiError('item already purchased', 409);
    if (item.assigneeId !== null) return apiError('item already assigned', 409);

    item.assigneeId = ctx.user.id;
    return HttpResponse.json(toGroceryResponse(ctx.house, item));
  }),

  http.delete('/api/houses/:houseId/groceries/:itemId/assign', ({ request, params }) => {
    const houseId = String(params.houseId);
    const itemId = String(params.itemId);
    const ctx = requireAuthorizedMember(request, houseId);
    if (ctx instanceof Response) return ctx;

    const item = findItemInHouse(houseId, itemId);
    if (!item) return apiError('Grocery item not found', 404);
    if (item.isPurchased) return apiError('item already purchased', 409);
    if (item.assigneeId !== ctx.user.id) {
      return apiError('only the assignee can unassign', 403);
    }

    item.assigneeId = null;
    return HttpResponse.json(toGroceryResponse(ctx.house, item));
  }),

  http.put('/api/houses/:houseId/groceries/:itemId/purchase', ({ request, params }) => {
    const houseId = String(params.houseId);
    const itemId = String(params.itemId);
    const ctx = requireAuthorizedMember(request, houseId);
    if (ctx instanceof Response) return ctx;

    const item = findItemInHouse(houseId, itemId);
    if (!item) return apiError('Grocery item not found', 404);
    if (item.isPurchased) return apiError('item already purchased', 409);

    item.previousAssigneeId = item.assigneeId;
    item.assigneeId = ctx.user.id;
    item.purchasedById = ctx.user.id;
    item.isPurchased = true;
    item.purchasedAt = toUtcLocalDateTime(new Date());

    if (item.createdById && item.createdById !== ctx.user.id) {
      item.creditedFivePoints = true;
      ctx.user.points.total += 5;
      ctx.user.points.thisMonth += 5;
    } else {
      item.creditedFivePoints = false;
    }

    return HttpResponse.json(toGroceryResponse(ctx.house, item));
  }),

  http.put('/api/houses/:houseId/groceries/:itemId/unpurchase', ({ request, params }) => {
    const houseId = String(params.houseId);
    const itemId = String(params.itemId);
    const ctx = requireAuthorizedMember(request, houseId);
    if (ctx instanceof Response) return ctx;

    const item = findItemInHouse(houseId, itemId);
    if (!item) return apiError('Grocery item not found', 404);
    // API: GroceryService lança ConflictException (409).
    if (!item.isPurchased) return apiError('item is not purchased', 409);
    if (item.purchasedById !== ctx.user.id) {
      return apiError('only the buyer can unpurchase', 403);
    }
    if (!isWithinUnpurchaseWindow(item.purchasedAt)) {
      return apiError('unpurchase window expired', 400);
    }

    const previousIsStillMember =
      item.previousAssigneeId !== null &&
      ctx.house.members.some((m) => m.id === item.previousAssigneeId);

    item.assigneeId = previousIsStillMember ? item.previousAssigneeId : null;
    item.previousAssigneeId = null;
    item.purchasedById = null;
    item.purchasedAt = null;
    item.isPurchased = false;

    if (item.creditedFivePoints) {
      item.creditedFivePoints = false;
      ctx.user.points.total = Math.max(0, ctx.user.points.total - 5);
      ctx.user.points.thisMonth = Math.max(0, ctx.user.points.thisMonth - 5);
    }

    return HttpResponse.json(toGroceryResponse(ctx.house, item));
  }),
];
