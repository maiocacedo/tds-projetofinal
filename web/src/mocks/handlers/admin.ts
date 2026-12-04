import { http, HttpResponse, type HttpHandler } from 'msw';
import type { AdminUser, PermissionDto } from '../../api/admin';
import { PERMISSIONS } from '../../api/me';
import {
  db,
  findMockUser,
  HOUSE_JABUTICABA_ID,
  HOUSE_VERDE_ID,
  USER_PERMISSIONS,
  type MockUser,
} from '../db';

export const ADMIN_SEED_PERMISSIONS: PermissionDto[] = [
  { name: PERMISSIONS.MANAGE_PROFILE, description: 'Ver e editar o próprio perfil' },
  {
    name: PERMISSIONS.SEARCH_HOUSES,
    description: 'Buscar casas e ver detalhes e compatibilidade',
  },
  {
    name: PERMISSIONS.MANAGE_HOUSE,
    description: 'Criar casa, editar casa e remover moradores',
  },
  { name: PERMISSIONS.MATCH, description: 'Solicitar, listar e votar em pedidos de vaga' },
  {
    name: PERMISSIONS.MANAGE_EXPENSES,
    description: 'Despesas, divisões, votos e pagamentos',
  },
  { name: PERMISSIONS.MANAGE_CHORES, description: 'Tarefas domésticas' },
  { name: PERMISSIONS.MANAGE_GROCERIES, description: 'Lista de mercado' },
  { name: PERMISSIONS.VIEW_DASHBOARD, description: 'Mural da casa' },
  { name: PERMISSIONS.ADMIN_USERS, description: 'Administrar usuários e permissões' },
];

const KNOWN_PERMISSION_NAMES = new Set(ADMIN_SEED_PERMISSIONS.map((p) => p.name));

const extraSeedUsers: AdminUser[] = [
  {
    id: 'user-carla',
    name: 'Carla Mendes',
    email: 'carla@nossoteto.dev',
    houseId: HOUSE_JABUTICABA_ID,
    houseName: 'República Jabuticaba',
    permissions: [
      PERMISSIONS.MANAGE_PROFILE,
      PERMISSIONS.SEARCH_HOUSES,
      PERMISSIONS.MANAGE_EXPENSES,
      PERMISSIONS.MANAGE_CHORES,
      PERMISSIONS.VIEW_DASHBOARD,
    ],
  },
  {
    id: 'user-diego',
    name: 'Diego Ramos',
    email: 'diego@nossoteto.dev',
    houseId: HOUSE_VERDE_ID,
    houseName: 'Casa Verde',
    permissions: [...USER_PERMISSIONS],
  },
  {
    id: 'user-lucas',
    name: 'Lucas Ferreira',
    email: 'lucas@nossoteto.dev',
    houseId: null,
    houseName: null,
    permissions: [PERMISSIONS.MANAGE_PROFILE, PERMISSIONS.SEARCH_HOUSES],
  },
];

let extraUsers: AdminUser[] = structuredClone(extraSeedUsers);

export function resetAdminMocks(): void {
  extraUsers = structuredClone(extraSeedUsers);
}

function apiError(error: string, status: number) {
  return HttpResponse.json({ error }, { status });
}

function authenticateAdmin(request: Request): MockUser | Response {
  const auth = request.headers.get('Authorization');
  const actor = findMockUser(db.session.userId);
  if (!db.session.accessToken || auth !== `Bearer ${db.session.accessToken}` || !actor) {
    return apiError('Authentication required', 401);
  }
  if (!actor.permissions.includes(PERMISSIONS.ADMIN_USERS)) {
    return apiError('Insufficient permission', 403);
  }
  return actor;
}

function toAdminUser(user: Pick<AdminUser, 'id' | 'name' | 'email' | 'houseId' | 'houseName' | 'permissions'>): AdminUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    houseId: user.houseId,
    houseName: user.houseName,
    permissions: [...user.permissions].sort(),
  };
}

function listAllUsers(): AdminUser[] {
  const seenIds = new Set(db.users.map((u) => u.id));
  return [
    ...db.users.map(toAdminUser),
    ...extraUsers.filter((u) => !seenIds.has(u.id)).map(toAdminUser),
  ];
}

export const handlers: HttpHandler[] = [
  http.get('/api/admin/users', ({ request }) => {
    const actor = authenticateAdmin(request);
    if (actor instanceof Response) return actor;
    return HttpResponse.json(listAllUsers());
  }),

  http.get('/api/admin/permissions', ({ request }) => {
    const actor = authenticateAdmin(request);
    if (actor instanceof Response) return actor;
    return HttpResponse.json(ADMIN_SEED_PERMISSIONS);
  }),

  http.put('/api/admin/users/:id/permissions', async ({ request, params }) => {
    const actor = authenticateAdmin(request);
    if (actor instanceof Response) return actor;

    const targetId = String(params.id);
    const dbTarget = db.users.find((u) => u.id === targetId);
    const extraTarget = extraUsers.find((u) => u.id === targetId);
    const target = dbTarget ?? extraTarget;
    if (!target) {
      return apiError(`User not found: ${targetId}`, 404);
    }

    let body: unknown = null;
    try {
      body = await request.json();
    } catch {
      return apiError('permissions is required', 400);
    }

    const rawPermissions =
      body && typeof body === 'object'
        ? (body as { permissions?: unknown }).permissions
        : undefined;

    if (!Array.isArray(rawPermissions)) {
      return apiError('permissions is required', 400);
    }

    if (
      rawPermissions.some(
        (name) => typeof name !== 'string' || name.trim().length === 0,
      )
    ) {
      return apiError('Permission names must not be null or blank', 400);
    }

    const requested = Array.from(new Set(rawPermissions as string[])).sort();

    if (target.id === actor.id && !requested.includes(PERMISSIONS.ADMIN_USERS)) {
      return apiError('An administrator cannot remove their own ROLE_ADMIN_USERS', 400);
    }

    const unknown = requested.filter((name) => !KNOWN_PERMISSION_NAMES.has(name));
    if (unknown.length > 0) {
      return apiError(`Unknown permission: ${unknown.join(', ')}`, 400);
    }

    target.permissions = requested;
    return HttpResponse.json(toAdminUser(target));
  }),
];
