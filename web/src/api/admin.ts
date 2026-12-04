import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { z } from 'zod';
import { request } from '../auth/apiClient';
import { PERMISSIONS, type Permission } from './me';
import { queryKeys } from './queryKeys';

export const STANDARD_USER_PERMISSIONS: readonly Permission[] = [
  PERMISSIONS.MANAGE_PROFILE,
  PERMISSIONS.SEARCH_HOUSES,
  PERMISSIONS.MANAGE_HOUSE,
  PERMISSIONS.MATCH,
  PERMISSIONS.MANAGE_EXPENSES,
  PERMISSIONS.MANAGE_CHORES,
  PERMISSIONS.MANAGE_GROCERIES,
  PERMISSIONS.VIEW_DASHBOARD,
];

export const ADMIN_USER_PERMISSIONS: readonly Permission[] = [
  ...STANDARD_USER_PERMISSIONS,
  PERMISSIONS.ADMIN_USERS,
];

export const PERMISSION_LABELS: Record<Permission, string> = {
  [PERMISSIONS.MANAGE_PROFILE]: 'Perfil',
  [PERMISSIONS.SEARCH_HOUSES]: 'Explorar casas',
  [PERMISSIONS.MANAGE_HOUSE]: 'Gerenciar casa',
  [PERMISSIONS.MATCH]: 'Pedidos e votos de vaga',
  [PERMISSIONS.MANAGE_EXPENSES]: 'Despesas',
  [PERMISSIONS.MANAGE_CHORES]: 'Tarefas domésticas',
  [PERMISSIONS.MANAGE_GROCERIES]: 'Lista de mercado',
  [PERMISSIONS.VIEW_DASHBOARD]: 'Mural da casa',
  [PERMISSIONS.ADMIN_USERS]: 'Administrar usuários',
};

export function getPermissionLabel(name: string): string {
  return Object.prototype.hasOwnProperty.call(PERMISSION_LABELS, name)
    ? PERMISSION_LABELS[name as Permission]
    : name;
}

export const adminUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  email: z.string(),
  houseId: z.string().nullable().default(null),
  houseName: z.string().nullable().default(null),
  permissions: z.array(z.string()).default([]),
});

export type AdminUser = z.infer<typeof adminUserSchema>;
export type AdminUserResponse = AdminUser;

export const permissionDtoSchema = z.object({
  name: z.string(),
  description: z
    .string()
    .nullish()
    .transform((value) => value ?? ''),
});

export type PermissionDto = z.infer<typeof permissionDtoSchema>;

export function fetchAdminUsers(): Promise<AdminUser[]> {
  return request('/api/admin/users', {
    schema: z.array(adminUserSchema),
  });
}

export function fetchAdminPermissions(): Promise<PermissionDto[]> {
  return request('/api/admin/permissions', {
    schema: z.array(permissionDtoSchema),
  });
}

export function updateUserPermissions(
  userId: string,
  permissions: string[],
): Promise<AdminUser> {
  return request(`/api/admin/users/${encodeURIComponent(userId)}/permissions`, {
    method: 'PUT',
    json: { permissions },
    schema: adminUserSchema,
  });
}

export function useAdminUsersQuery() {
  return useQuery({
    queryKey: queryKeys.adminUsers,
    queryFn: fetchAdminUsers,
  });
}

export function useAdminPermissionsQuery() {
  return useQuery({
    queryKey: queryKeys.adminPermissions,
    queryFn: fetchAdminPermissions,
  });
}

export interface UpdateUserPermissionsVariables {
  userId: string;
  permissions: string[];
}

export function useUpdateUserPermissionsMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({ userId, permissions }: UpdateUserPermissionsVariables) =>
      updateUserPermissions(userId, permissions),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: queryKeys.adminUsers });
    },
  });
}
