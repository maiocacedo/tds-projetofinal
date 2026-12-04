import { ShieldAlert, ShieldCheck, UserRound } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import {
  ADMIN_USER_PERMISSIONS,
  getPermissionLabel,
  STANDARD_USER_PERMISSIONS,
  useUpdateUserPermissionsMutation,
  type AdminUser,
  type PermissionDto,
} from '../../api/admin';
import { translateApiError } from '../../api/errors';
import { PERMISSIONS } from '../../api/me';
import { ApiError } from '../../auth/apiClient';
import { useSession } from '../../auth/SessionContext';
import {
  Alert,
  Button,
  Dialog,
  Panel,
  StatusChip,
  Switch,
  useToast,
} from '../../components';

const FALLBACK_CATALOG: PermissionDto[] = [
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

export interface PermissionEditorPanelProps {
  user: AdminUser | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  permissionsCatalog: PermissionDto[];
  currentUserId: string | null;
}

export function PermissionEditorPanel({
  user,
  open,
  onOpenChange,
  permissionsCatalog,
  currentUserId,
}: PermissionEditorPanelProps) {
  const { refreshMe } = useSession();
  const toast = useToast();
  const updateMutation = useUpdateUserPermissionsMutation();

  const [draftPermissions, setDraftPermissions] = useState<Set<string>>(new Set());
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const isSelf = Boolean(user && currentUserId && user.id === currentUserId);

  useEffect(() => {
    if (open && user) {
      setDraftPermissions(new Set(user.permissions));
      setConfirmOpen(false);
      setSubmitError(null);
    }
  }, [open, user]);

  const catalog = useMemo<PermissionDto[]>(() => {
    if (permissionsCatalog.length === 0) return FALLBACK_CATALOG;
    const byName = new Map(permissionsCatalog.map((p) => [p.name, p]));
    const ordered: PermissionDto[] = ADMIN_USER_PERMISSIONS.map((name) => {
      const fromApi = byName.get(name);
      const fallback = FALLBACK_CATALOG.find((item) => item.name === name);
      return {
        name,
        description: fromApi?.description || fallback?.description || '',
      };
    });
    for (const item of permissionsCatalog) {
      if (!ordered.some((entry) => entry.name === item.name)) {
        ordered.push(item);
      }
    }
    return ordered;
  }, [permissionsCatalog]);

  const { added, removed } = useMemo(() => {
    const initial = new Set(user?.permissions ?? []);
    const orderedNames = catalog.map((item) => item.name);
    return {
      added: orderedNames.filter((name) => draftPermissions.has(name) && !initial.has(name)),
      removed: orderedNames.filter((name) => !draftPermissions.has(name) && initial.has(name)),
    };
  }, [catalog, draftPermissions, user]);

  const hasChanges = added.length > 0 || removed.length > 0;

  const handleTogglePermission = (name: string, nextChecked: boolean) => {
    if (isSelf && name === PERMISSIONS.ADMIN_USERS && !nextChecked) {
      return;
    }
    setDraftPermissions((prev) => {
      const next = new Set(prev);
      if (nextChecked) {
        next.add(name);
      } else {
        next.delete(name);
      }
      return next;
    });
  };

  const applyStandardPreset = () => {
    const next = new Set<string>(STANDARD_USER_PERMISSIONS);
    if (isSelf) {
      next.add(PERMISSIONS.ADMIN_USERS);
    }
    setDraftPermissions(next);
  };

  const applyAdminPreset = () => {
    setDraftPermissions(new Set<string>(ADMIN_USER_PERMISSIONS));
  };

  const handleConfirmSave = async () => {
    if (!user) return;
    setSubmitError(null);
    try {
      const orderedNames = Array.from(draftPermissions).sort();
      await updateMutation.mutateAsync({
        userId: user.id,
        permissions: orderedNames,
      });
      if (isSelf) {
        await refreshMe();
      }
      toast.show({
        tone: 'feito',
        message: `Permissões de ${user.name} atualizadas.`,
      });
      onOpenChange(false);
    } catch (err) {
      const message =
        err instanceof ApiError
          ? err.message
          : translateApiError(
              err instanceof Error ? err.message : '',
              'Não foi possível atualizar as permissões.',
            );
      setSubmitError(message);
      throw err;
    }
  };

  const panelDescription = user
    ? `${user.email} · ${user.houseName ?? 'Sem casa'}`
    : undefined;

  return (
    <>
      <Panel
        open={open}
        onOpenChange={(next) => {
          if (!next) {
            setConfirmOpen(false);
            setSubmitError(null);
          }
          onOpenChange(next);
        }}
        title={user ? `Permissões de ${user.name}` : 'Permissões'}
        description={panelDescription}
        footer={
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="secondary" onClick={() => onOpenChange(false)}>
              Cancelar
            </Button>
            <Button
              variant="primary"
              disabled={!hasChanges}
              onClick={() => {
                setSubmitError(null);
                setConfirmOpen(true);
              }}
            >
              Salvar alterações
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          <div className="space-y-2">
            <p className="text-xs font-bold uppercase tracking-wide text-legenda">
              Atalhos rápidos
            </p>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={applyStandardPreset}
                className="justify-start"
              >
                <UserRound aria-hidden="true" className="size-4 shrink-0" />
                Morador padrão
              </Button>
              <Button
                variant="secondary"
                size="sm"
                onClick={applyAdminPreset}
                className="justify-start"
              >
                <ShieldCheck aria-hidden="true" className="size-4 shrink-0" />
                Admin do sistema
              </Button>
            </div>
          </div>

          {isSelf && (
            <Alert
              tone="neutro"
              title="Trava de segurança ativa"
              description="Você está editando a própria conta: a permissão de administração permanece ativada mesmo ao usar o atalho Morador padrão."
            />
          )}

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wide text-legenda">
                Permissões ({draftPermissions.size} de {catalog.length})
              </p>
            </div>
            <div className="divide-y divide-linha rounded-[20px] border border-linha bg-superficie/45 px-4">
              {catalog.map((permission) => {
                const isAdminPerm = permission.name === PERMISSIONS.ADMIN_USERS;
                const isLocked = isSelf && isAdminPerm;
                const switchDescription = isLocked
                  ? `${permission.description}. Você não pode remover a própria permissão de administração.`
                  : permission.description;

                return (
                  <div key={permission.name} className="py-3">
                    <Switch
                      label={getPermissionLabel(permission.name)}
                      description={switchDescription}
                      checked={draftPermissions.has(permission.name)}
                      disabled={isLocked}
                      onCheckedChange={(checked) =>
                        handleTogglePermission(permission.name, checked)
                      }
                    />
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </Panel>

      <Dialog
        open={confirmOpen}
        onOpenChange={(next) => {
          setConfirmOpen(next);
          if (!next) setSubmitError(null);
        }}
        title="Confirmar alterações de permissões"
        description={
          user
            ? `Confira o que muda para ${user.name} antes de confirmar.`
            : undefined
        }
        confirmLabel="Confirmar e salvar"
        cancelLabel="Cancelar"
        loading={updateMutation.isPending}
        onConfirm={handleConfirmSave}
      >
        <div className="space-y-3">
          {submitError && <Alert tone="atrasado" title={submitError} />}

          {added.length > 0 && (
            <div className="rounded-[18px] bg-feito-fundo/65 p-3.5">
              <div className="mb-1.5 flex items-center gap-2">
                <StatusChip tone="feito">Dá</StatusChip>
                <span className="text-xs font-semibold text-feito-texto">
                  {added.length === 1
                    ? '1 permissão adicionada'
                    : `${added.length} permissões adicionadas`}
                </span>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-sm font-semibold text-tinta">
                {added.map((name) => (
                  <li key={name}>{getPermissionLabel(name)}</li>
                ))}
              </ul>
            </div>
          )}

          {removed.length > 0 && (
            <div className="rounded-[18px] bg-atrasado-fundo/65 p-3.5">
              <div className="mb-1.5 flex items-center gap-2">
                <StatusChip tone="atrasado">Tira</StatusChip>
                <span className="text-xs font-semibold text-atrasado-texto">
                  {removed.length === 1
                    ? '1 permissão removida'
                    : `${removed.length} permissões removidas`}
                </span>
              </div>
              <ul className="list-disc space-y-1 pl-5 text-sm font-semibold text-tinta">
                {removed.map((name) => (
                  <li key={name}>{getPermissionLabel(name)}</li>
                ))}
              </ul>
            </div>
          )}

          <Alert
            tone="vence-logo"
            title="Sessão encerrada em até 15 minutos"
            description="Os refresh tokens dessa pessoa serão revogados agora. O token de acesso atual expira em até 15 min, quando ela precisará entrar novamente."
          />

          {isSelf && (
            <div className="flex items-center gap-2 text-xs text-texto-suave">
              <ShieldAlert aria-hidden="true" className="size-4 shrink-0 text-tomate-escuro" />
              <span>Sua permissão de administração continua ativa.</span>
            </div>
          )}
        </div>
      </Dialog>
    </>
  );
}
