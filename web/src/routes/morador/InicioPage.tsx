import {
  ArrowRight,
  CheckCircle2,
  ListChecks,
  LoaderCircle,
  Receipt,
  ShoppingBasket,
  Sparkles,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  useCompleteChoreMutation,
  useUncompleteChoreMutation,
} from '../../api/chores';
import {
  getDueDateDiffDays,
  parseLocalDate,
  useAssignGroceryFromDashboardMutation,
  useDashboardQuery,
  usePayExpenseFromDashboardMutation,
  type DashboardChore,
  type DashboardGrocery,
  type DashboardResponse,
  type DashboardSplit,
} from '../../api/dashboard';
import {
  usePurchaseGroceryMutation,
  useUnpurchaseGroceryMutation,
} from '../../api/groceries';
import { PERMISSIONS } from '../../api/me';
import { ApiError } from '../../auth/apiClient';
import { useSession } from '../../auth/SessionContext';
import {
  Alert,
  Button,
  ChecklistItem,
  EmptyState,
  StatusChip,
  useToast,
  type StatusTone,
} from '../../components';
import { buildPath, paths } from '../paths';

const currencyFormatter = new Intl.NumberFormat('pt-BR', {
  style: 'currency',
  currency: 'BRL',
});

const shortDateFormatter = new Intl.DateTimeFormat('pt-BR', {
  day: '2-digit',
  month: '2-digit',
});

function formatCurrency(value: number): string {
  return currencyFormatter.format(value);
}

function formatError(error: unknown, fallback: string): string {
  if (error instanceof ApiError) return error.message;
  return fallback;
}

function formatDueLabel(
  diffDays: number | null,
  dueDate: string | null | undefined,
): string {
  if (diffDays === null) return 'Sem vencimento';
  if (diffDays < -1) return `Atrasada há ${Math.abs(diffDays)} dias`;
  if (diffDays === -1) return 'Atrasada · venceu ontem';
  if (diffDays === 0) return 'Vence hoje';
  if (diffDays === 1) return 'Vence amanhã';
  if (diffDays <= 3) return `Vence em ${diffDays} dias`;
  const parsed = parseLocalDate(dueDate);
  return parsed
    ? `Vence em ${shortDateFormatter.format(parsed)}`
    : `Vence em ${diffDays} dias`;
}

function splitTone(diffDays: number | null): StatusTone {
  if (diffDays === null) return 'neutro';
  if (diffDays < 0) return 'atrasado';
  if (diffDays <= 3) return 'vence-logo';
  return 'neutro';
}

function choreStatusMeta(status: DashboardChore['status']): {
  label: string;
  tone: StatusTone;
} {
  switch (status) {
    case 'DELAYED':
      return { label: 'Atrasada', tone: 'atrasado' };
    case 'COMPLETED':
      return { label: 'Feita', tone: 'feito' };
    case 'PENDING':
      return { label: 'Pendente', tone: 'neutro' };
  }
}

function choreStatusPriority(status: DashboardChore['status']): number {
  switch (status) {
    case 'DELAYED':
      return 0;
    case 'PENDING':
      return 1;
    case 'COMPLETED':
      return 2;
  }
}

function choreFrequencyLabel(
  frequency: DashboardChore['frequency'],
): string | null {
  switch (frequency) {
    case 'ONCE':
      return '1× na semana';
    case 'TWICE':
      return '2× na semana';
    case 'THRICE':
      return '3× na semana';
    case 'DAILY':
      return 'Todo dia';
    case 'BIWEEKLY':
      return 'A cada 2 semanas';
    default:
      return null;
  }
}

function formatSplitSummary(splits: DashboardSplit[]): string {
  const titles = splits
    .map((split) => split.expenseTitle?.trim())
    .filter((title): title is string => Boolean(title));
  if (titles.length === 0) return 'Parcelas em aberto';
  if (titles.length === 1) return titles[0];
  if (titles.length === 2) return `${titles[0]} e ${titles[1]}`;
  return `${titles.slice(0, -1).join(', ')} e ${titles[titles.length - 1]}`;
}

function buildChoreChecklistMeta(chore: DashboardChore): string {
  const parts: string[] = [];
  if (chore.choreType === 'ROTATIONAL') {
    parts.push('Rotativa');
  } else if (chore.choreType === 'FIXED') {
    parts.push('Fixa');
  }

  const required = chore.requiredCompletions ?? 1;
  const completed = chore.completionsThisCycle ?? 0;
  if (required > 1) {
    parts.push(`${completed} de ${required}`);
  }

  const freqLabel = choreFrequencyLabel(chore.frequency);
  if (freqLabel && (required > 1 || chore.frequency === 'BIWEEKLY')) {
    parts.push(freqLabel);
  } else if (chore.status === 'DELAYED') {
    parts.push('atrasada');
  } else if (chore.status === 'COMPLETED') {
    parts.push('feita esta semana');
  } else {
    parts.push('sua vez até domingo');
  }

  return parts.join(' · ');
}

function buildDelayedAlertItems(
  dashboard: DashboardResponse,
  userId: string | undefined,
) {
  const choreById = new Map(
    dashboard.houseChores.map((chore) => [chore.id, chore]),
  );
  const delayedChores =
    dashboard.delayedChores ??
    dashboard.houseChores
      .filter((chore) => chore.status === 'DELAYED')
      .map((chore) => ({
        id: chore.id,
        description: chore.description,
        assigneeName:
          chore.effectiveAssigneeName ?? chore.currentAssigneeName ?? null,
      }));
  return delayedChores
    .map((delayed) => {
      const matched = choreById.get(delayed.id);
      const assigneeId = matched
        ? (matched.effectiveAssigneeId ?? matched.currentAssigneeId ?? null)
        : null;
      const isMine = Boolean(userId && assigneeId === userId);
      return { ...delayed, isMine };
    })
    .sort((a, b) => Number(b.isMine) - Number(a.isMine));
}

export function InicioPage() {
  const { user, hasPermission } = useSession();
  const toast = useToast();
  const houseId = user?.houseId ?? '';

  const { data, isLoading, isError, error, refetch } = useDashboardQuery(houseId);
  const payExpenseMutation = usePayExpenseFromDashboardMutation(houseId);
  const assignGroceryMutation = useAssignGroceryFromDashboardMutation(houseId);
  const completeChoreMutation = useCompleteChoreMutation(houseId);
  const uncompleteChoreMutation = useUncompleteChoreMutation(houseId);
  const purchaseGroceryMutation = usePurchaseGroceryMutation(houseId);
  const unpurchaseGroceryMutation = useUnpurchaseGroceryMutation(houseId);

  const [pendingChoreIds, setPendingChoreIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [purchasingGroceryIds, setPurchasingGroceryIds] = useState<Set<string>>(
    () => new Set(),
  );

  const canManageExpenses = hasPermission(PERMISSIONS.MANAGE_EXPENSES);
  const canManageChores = hasPermission(PERMISSIONS.MANAGE_CHORES);
  const canManageGroceries = hasPermission(PERMISSIONS.MANAGE_GROCERIES);
  const canManageMatches = hasPermission(PERMISSIONS.MATCH);
  const canManageProfile = hasPermission(PERMISSIONS.MANAGE_PROFILE);

  const points = data?.points;
  const firstName = user?.name?.trim().split(/\s+/)[0] ?? 'morador';
  const houseTitle = data?.houseName ?? user?.houseName ?? 'Sua casa';

  const handlePayExpense = (expenseId: string) => {
    if (!houseId || payExpenseMutation.isPending) return;
    payExpenseMutation.mutate(expenseId, {
      onSuccess: () => {
        toast.show({
          message: 'Pagamento registrado! Se estiver no prazo, +10 pontos.',
          tone: 'feito',
        });
      },
      onError: (err) => {
        toast.show({
          message: formatError(
            err,
            'Não foi possível registrar o pagamento agora.',
          ),
          tone: 'atrasado',
        });
      },
    });
  };

  const handleAssignGrocery = (itemId: string) => {
    if (!houseId || assignGroceryMutation.isPending) return;
    assignGroceryMutation.mutate(itemId, {
      onSuccess: () => {
        toast.show({
          message: 'Você assumiu o item no mercado.',
          tone: 'feito',
        });
      },
      onError: (err) => {
        toast.show({
          message: formatError(err, 'Não foi possível assumir o item agora.'),
          tone: 'atrasado',
        });
      },
    });
  };

  const handleToggleChore = (chore: DashboardChore, nextChecked: boolean) => {
    if (!houseId || !canManageChores || pendingChoreIds.has(chore.id)) return;
    const isCompleting = nextChecked || chore.status !== 'COMPLETED';
    const required = chore.requiredCompletions ?? 1;
    const nextCompletions = Math.min(
      required,
      (chore.completionsThisCycle ?? 0) + 1,
    );

    setPendingChoreIds((prev) => {
      const next = new Set(prev);
      next.add(chore.id);
      return next;
    });

    const release = () => {
      setPendingChoreIds((prev) => {
        const next = new Set(prev);
        next.delete(chore.id);
        return next;
      });
    };

    if (isCompleting) {
      completeChoreMutation.mutate(chore.id, {
        onSuccess: () => {
          const finished = nextCompletions >= required;
          toast.show({
            message: finished
              ? 'Tarefa concluída! Fechando no prazo, +20 pontos.'
              : `Progresso registrado (${nextCompletions} de ${required}).`,
            tone: 'feito',
          });
        },
        onError: (err) => {
          toast.show({
            message: formatError(
              err,
              'Não foi possível atualizar a tarefa agora.',
            ),
            tone: 'atrasado',
          });
        },
        onSettled: release,
      });
    } else {
      uncompleteChoreMutation.mutate(chore.id, {
        onSuccess: () => {
          toast.show({
            message: 'Conclusão desfeita.',
            tone: 'neutro',
          });
        },
        onError: (err) => {
          toast.show({
            message: formatError(
              err,
              'Não foi possível desfazer a tarefa agora.',
            ),
            tone: 'atrasado',
          });
        },
        onSettled: release,
      });
    }
  };

  const handlePurchaseAssumedGrocery = (item: DashboardGrocery) => {
    if (!houseId || !canManageGroceries || purchasingGroceryIds.has(item.id)) {
      return;
    }
    const earnsPoints = Boolean(item.createdById && item.createdById !== user?.id);

    setPurchasingGroceryIds((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });

    purchaseGroceryMutation.mutate(item.id, {
      onSuccess: () => {
        toast.show({
          message: earnsPoints
            ? `${item.itemName} marcado como comprado! +5 pontos.`
            : `${item.itemName} marcado como comprado.`,
          tone: 'feito',
          action: {
            label: 'Desfazer',
            onAction: () => {
              unpurchaseGroceryMutation.mutate(item.id, {
                onError: (undoErr) => {
                  toast.show({
                    message: formatError(
                      undoErr,
                      'Não foi possível desfazer a compra agora.',
                    ),
                    tone: 'atrasado',
                  });
                },
              });
            },
          },
        });
      },
      onError: (err) => {
        toast.show({
          message: formatError(
            err,
            'Não foi possível marcar a compra agora.',
          ),
          tone: 'atrasado',
        });
      },
      onSettled: () => {
        setPurchasingGroceryIds((prev) => {
          const next = new Set(prev);
          next.delete(item.id);
          return next;
        });
      },
    });
  };

  const payingExpenseId = payExpenseMutation.isPending
    ? payExpenseMutation.variables
    : undefined;
  const assigningItemId = assignGroceryMutation.isPending
    ? assignGroceryMutation.variables
    : undefined;

  const unpaidSplits = (data?.pendingSplitsForUser ?? []).filter(
    (split) => !split.isPaid,
  );
  const urgentSplits = unpaidSplits
    .map((split) => ({
      split,
      diffDays: getDueDateDiffDays(split.dueDate),
    }))
    .filter(
      (
        item,
      ): item is { split: (typeof unpaidSplits)[number]; diffDays: number } =>
        item.diffDays !== null && item.diffDays <= 3,
    )
    .sort((a, b) => a.diffDays - b.diffDays);

  const delayedAlerts = data ? buildDelayedAlertItems(data, user?.id) : [];

  const sortedHouseChores = [...(data?.houseChores ?? [])].sort(
    (a, b) => choreStatusPriority(a.status) - choreStatusPriority(b.status),
  );

  const myChores = sortedHouseChores.filter(
    (chore) =>
      (chore.effectiveAssigneeId ?? chore.currentAssigneeId) === user?.id,
  );

  const unpurchasedGroceries = (data?.pendingGroceries ?? []).filter(
    (item) => !item.isPurchased,
  );

  const myAssignedGroceries = unpurchasedGroceries.filter(
    (item) => (item.assigneeId ?? item.assignee?.id ?? null) === user?.id,
  );

  const hasTopAlerts = delayedAlerts.length > 0 || urgentSplits.length > 0;
  const hasAssignedForMe = myChores.length > 0 || myAssignedGroceries.length > 0;

  return (
    <div className="space-y-6">
      <header className="flex flex-col gap-1">
        <p className="text-[13px] font-semibold text-legenda">{houseTitle}</p>
        <h1 className="text-2xl font-extrabold tracking-tight text-tinta sm:text-[32px]">
          Olá, {firstName}
        </h1>
      </header>

      {isLoading && !data && (
        <div
          role="status"
          aria-live="polite"
          className="flex min-h-40 items-center justify-center gap-2 rounded-[28px] bg-superficie p-6 text-texto-suave"
        >
          <LoaderCircle
            aria-hidden="true"
            className="size-5 motion-safe:animate-spin"
          />
          <span>Carregando resumo da casa…</span>
        </div>
      )}

      {isError && !data && (
        <Alert
          tone="atrasado"
          title="Não foi possível carregar o Início"
          description={formatError(
            error,
            'Confira sua conexão e tente de novo.',
          )}
          action={{
            label: 'Tentar de novo',
            onClick: () => void refetch(),
          }}
        />
      )}

      {data && (
        <>
          {hasTopAlerts && (
            <section
              aria-label="Alertas da casa"
              className="flex flex-col gap-3 lg:flex-row lg:flex-wrap lg:[&>*]:flex-[1_1_20rem]"
            >
              {delayedAlerts.map((delayed) => (
                <Alert
                  key={delayed.id}
                  tone="atrasado"
                  title={`${delayed.description} está atrasada`}
                  description={
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>
                        {delayed.isMine
                          ? 'Está com você.'
                          : delayed.assigneeName
                            ? `${delayed.assigneeName} · pendente na semana`
                            : 'Confira o andamento da semana.'}
                      </span>
                      {canManageChores && (
                        <Link
                          to={paths.tarefas}
                          className="inline-flex min-h-11 items-center font-bold underline underline-offset-2"
                        >
                          Ver tarefas
                        </Link>
                      )}
                    </span>
                  }
                />
              ))}

              {urgentSplits.map(({ split, diffDays }) => (
                <Alert
                  key={split.id}
                  tone={diffDays < 0 ? 'atrasado' : 'vence-logo'}
                  title={`${split.expenseTitle ?? 'Conta da casa'} · ${formatDueLabel(diffDays, split.dueDate)}`}
                  description={
                    <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <span>Sua parte: {formatCurrency(split.amountDue)}</span>
                      {canManageExpenses && (
                        <Link
                          to={
                            split.expenseId
                              ? buildPath.despesaDetalhe(split.expenseId)
                              : paths.contas
                          }
                          className="inline-flex min-h-11 items-center font-bold underline underline-offset-2"
                        >
                          Ver conta
                        </Link>
                      )}
                    </span>
                  }
                  action={
                    canManageExpenses && split.expenseId
                      ? {
                          label: 'Paguei',
                          onClick: () =>
                            handlePayExpense(split.expenseId as string),
                        }
                      : undefined
                  }
                />
              ))}
            </section>
          )}

          <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
            {/* Coluna esquerda (A2-desktop): Você deve à casa, Pra você esta semana, Pontos */}
            <div className="space-y-6 lg:col-span-7">
              <section
                aria-labelledby="inicio-deve-heading"
                className="overflow-hidden rounded-[28px] border border-linha bg-superficie"
              >
                <div className="bg-tomate p-6 text-fundo">
                  <div className="flex flex-wrap items-end justify-between gap-4">
                    <div className="space-y-1.5">
                      <div className="flex items-center gap-2">
                        <Receipt aria-hidden="true" className="size-4 text-fundo/90" />
                        <h2
                          id="inicio-deve-heading"
                          className="text-[15px] font-semibold text-fundo"
                        >
                          Você deve à casa
                        </h2>
                      </div>
                      <p className="text-[36px] font-extrabold leading-none tracking-tight tabular-nums sm:text-[44px]">
                        {formatCurrency(data.totalPendingAmountForUser)}
                      </p>
                      <p className="text-sm font-medium text-fundo/95">
                        {unpaidSplits.length === 0
                          ? 'Tudo em dia este mês'
                          : formatSplitSummary(unpaidSplits)}
                      </p>
                    </div>
                    {canManageExpenses && (
                      <Link
                        to={paths.contas}
                        className="nt-press inline-flex min-h-11 items-center gap-1.5 rounded-full bg-fundo px-5 text-[15px] font-bold text-tomate-escuro hover:bg-superficie"
                      >
                        <span>Ver minhas contas</span>
                        <ArrowRight aria-hidden="true" className="size-4" />
                      </Link>
                    )}
                  </div>
                </div>

                <div className="p-5">
                  {unpaidSplits.length === 0 ? (
                    <div className="flex items-center gap-2.5 text-[15px] font-medium text-texto-suave">
                      <CheckCircle2
                        aria-hidden="true"
                        className="size-5 shrink-0 text-feito-texto"
                      />
                      <span>Tudo em dia! Você não tem parcelas pendentes.</span>
                    </div>
                  ) : (
                    <ul className="divide-y divide-linha">
                      {unpaidSplits.map((split) => {
                        const diffDays = getDueDateDiffDays(split.dueDate);
                        const detailPath = split.expenseId
                          ? buildPath.despesaDetalhe(split.expenseId)
                          : paths.contas;
                        const dueText = formatDueLabel(diffDays, split.dueDate);
                        return (
                          <li
                            key={split.id}
                            className="flex flex-wrap items-center justify-between gap-3 py-3 first:pt-0 last:pb-0"
                          >
                            <div className="min-w-0 flex-1 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                {canManageExpenses ? (
                                  <Link
                                    to={detailPath}
                                    className="inline-flex min-h-11 items-center font-bold text-tinta hover:text-tomate-escuro hover:underline underline-offset-2"
                                  >
                                    {split.expenseTitle ?? 'Despesa da casa'}
                                  </Link>
                                ) : (
                                  <span className="font-bold text-tinta">
                                    {split.expenseTitle ?? 'Despesa da casa'}
                                  </span>
                                )}
                                <StatusChip tone={splitTone(diffDays)}>
                                  {dueText}
                                </StatusChip>
                              </div>
                              <p className="text-sm font-semibold text-texto-suave tabular-nums">
                                {formatCurrency(split.amountDue)}
                              </p>
                            </div>
                            {canManageExpenses && split.expenseId && (
                              <Button
                                size="sm"
                                variant="primary"
                                loading={payingExpenseId === split.expenseId}
                                disabled={payExpenseMutation.isPending}
                                onClick={() =>
                                  handlePayExpense(split.expenseId as string)
                                }
                              >
                                Paguei
                              </Button>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </section>

              <section
                aria-labelledby="inicio-pra-voce-heading"
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <h2
                    id="inicio-pra-voce-heading"
                    className="text-xl font-bold text-tinta"
                  >
                    Pra você esta semana
                  </h2>
                  {canManageChores && (
                    <Link
                      to={paths.tarefas}
                      className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-tomate-escuro hover:underline underline-offset-2"
                    >
                      <span>Ver tarefas</span>
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                  )}
                </div>

                {!hasAssignedForMe ? (
                  <EmptyState
                    icon={<ListChecks />}
                    title="Tudo tranquilo por aqui"
                    description="Nenhuma tarefa ou compra atribuída a você esta semana."
                  />
                ) : (
                  <ul className="space-y-2.5">
                    {myChores.map((chore) => {
                      const statusMeta = choreStatusMeta(chore.status);
                      const isChecked = chore.status === 'COMPLETED';
                      const isBusy = pendingChoreIds.has(chore.id);
                      const required = chore.requiredCompletions ?? 1;
                      const completed = chore.completionsThisCycle ?? 0;

                      return (
                        <li key={`chore-${chore.id}`}>
                          <ChecklistItem
                            checked={isChecked}
                            disabled={!canManageChores || isBusy}
                            label={chore.description}
                            meta={buildChoreChecklistMeta(chore)}
                            onCheckedChange={(checked) =>
                              handleToggleChore(chore, checked)
                            }
                            action={
                              <StatusChip tone={statusMeta.tone}>
                                {required > 1 && !isChecked
                                  ? `${completed}/${required}`
                                  : statusMeta.label}
                              </StatusChip>
                            }
                          />
                        </li>
                      );
                    })}

                    {myAssignedGroceries.map((item) => {
                      const isPurchasing = purchasingGroceryIds.has(item.id);
                      const earnsPoints = Boolean(
                        item.createdById && item.createdById !== user?.id,
                      );
                      const label =
                        item.quantity > 1
                          ? `Comprar ${item.itemName} × ${item.quantity}`
                          : `Comprar ${item.itemName}`;

                      return (
                        <li key={`grocery-${item.id}`}>
                          <ChecklistItem
                            checked={isPurchasing}
                            disabled={!canManageGroceries || isPurchasing}
                            label={label}
                            meta={
                              earnsPoints
                                ? 'Mercado · você assumiu · +5 pts'
                                : 'Mercado · você assumiu'
                            }
                            onCheckedChange={(checked) => {
                              if (checked) {
                                handlePurchaseAssumedGrocery(item);
                              }
                            }}
                            action={
                              <StatusChip tone="neutro">Mercado</StatusChip>
                            }
                          />
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section
                aria-labelledby="inicio-pontos-heading"
                className="rounded-[24px] border-2 border-pontos-borda bg-pontos-fundo p-6 text-pontos-texto"
              >
                <div className="flex flex-wrap items-end justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <Sparkles
                        aria-hidden="true"
                        className="size-5 text-pontos-texto"
                      />
                      <h2
                        id="inicio-pontos-heading"
                        className="text-xl font-bold text-tinta"
                      >
                        Pontos do mês
                      </h2>
                    </div>
                    <p className="text-sm text-texto-suave">
                      Por fazer as coisas no prazo. Só somam, nunca descontam.
                    </p>
                  </div>

                  {points && (
                    <div className="flex items-baseline gap-1.5">
                      <span className="text-[40px] font-extrabold leading-none tracking-tight text-pontos-texto tabular-nums">
                        {points.mineThisMonth}
                      </span>
                      <span className="text-[15px] font-bold text-pontos-texto">
                        pts
                      </span>
                    </div>
                  )}
                </div>

                {points ? (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-pontos-borda pt-3.5">
                    <p className="text-sm text-texto-suave">
                      A casa somou{' '}
                      <strong className="font-bold text-tinta tabular-nums">
                        {points.houseThisMonth} pts
                      </strong>{' '}
                      este mês, juntos.
                    </p>
                    {canManageProfile && (
                      <Link
                        to={paths.perfil}
                        className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-pontos-texto hover:underline underline-offset-2"
                      >
                        <span>Ver histórico</span>
                        <ArrowRight aria-hidden="true" className="size-4" />
                      </Link>
                    )}
                  </div>
                ) : (
                  <p className="mt-3 text-[15px] text-texto-suave">
                    Pontos do mês indisponíveis.
                  </p>
                )}
              </section>
            </div>

            {/* Coluna direita (A2-desktop): Candidatos, Tarefas da casa (desktop), Faltando no mercado */}
            <div className="space-y-6 lg:col-span-5">
              {data.pendingMatchRequestsCount > 0 &&
                (canManageMatches ? (
                  <Link
                    to={paths.candidatos}
                    className="nt-press flex min-h-11 items-center justify-between gap-3 rounded-[22px] border-2 border-tinta bg-fundo px-5 py-4 text-tinta hover:bg-superficie"
                  >
                    <span className="flex items-center gap-3">
                      <span
                        aria-hidden="true"
                        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-superficie text-tinta"
                      >
                        <Users className="size-5" />
                      </span>
                      <span className="flex flex-col gap-0.5">
                        <span className="text-base font-bold leading-snug">
                          {data.pendingMatchRequestsCount === 1
                            ? '1 candidato espera seu voto'
                            : `${data.pendingMatchRequestsCount} candidatos esperam seu voto`}
                        </span>
                        <span className="text-[13px] text-legenda">
                          Confira a compatibilidade e vote em Casa
                        </span>
                      </span>
                    </span>
                    <span className="inline-flex shrink-0 items-center gap-1 text-[15px] font-bold">
                      <span>Votar</span>
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </span>
                  </Link>
                ) : (
                  <Alert
                    tone="neutro"
                    title={
                      data.pendingMatchRequestsCount === 1
                        ? '1 candidato espera seu voto'
                        : `${data.pendingMatchRequestsCount} candidatos esperam seu voto`
                    }
                    description="Confira os pedidos na aba Casa."
                  />
                ))}

              <section
                aria-labelledby="inicio-tarefas-casa-heading"
                className="hidden space-y-3 lg:block"
              >
                <div className="flex items-center justify-between gap-3">
                  <h2
                    id="inicio-tarefas-casa-heading"
                    className="text-xl font-bold text-tinta"
                  >
                    Tarefas da casa
                  </h2>
                  {canManageChores && (
                    <Link
                      to={paths.tarefas}
                      className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-tomate-escuro hover:underline underline-offset-2"
                    >
                      <span>Ver tarefas</span>
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                  )}
                </div>

                {sortedHouseChores.length === 0 ? (
                  <EmptyState
                    icon={<ListChecks />}
                    title="Sem tarefas cadastradas"
                    description="As tarefas da semana da casa aparecem aqui."
                  />
                ) : (
                  <ul className="divide-y divide-linha rounded-[20px] border border-linha bg-fundo px-4">
                    {sortedHouseChores.map((chore) => {
                      const statusMeta = choreStatusMeta(chore.status);
                      const assigneeId =
                        chore.effectiveAssigneeId ?? chore.currentAssigneeId;
                      const isMine = Boolean(user?.id && assigneeId === user.id);
                      const assigneeLabel = isMine
                        ? 'você'
                        : (chore.effectiveAssigneeName ??
                          chore.currentAssigneeName ??
                          'Sem responsável');
                      const required = chore.requiredCompletions ?? 1;
                      const completed = chore.completionsThisCycle ?? 0;

                      return (
                        <li
                          key={chore.id}
                          className="flex min-h-12 items-center justify-between gap-3 py-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-[15px] font-semibold text-tinta">
                              {chore.description}{' '}
                              <span className="font-medium text-legenda">
                                · {assigneeLabel}
                              </span>
                            </p>
                            {required > 1 && (
                              <p className="text-[13px] text-legenda">
                                {completed} de {required} na semana
                              </p>
                            )}
                          </div>
                          <StatusChip tone={statusMeta.tone}>
                            {statusMeta.label}
                          </StatusChip>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>

              <section
                aria-labelledby="inicio-mercado-heading"
                className="space-y-3"
              >
                <div className="flex items-center justify-between gap-3">
                  <h2
                    id="inicio-mercado-heading"
                    className="text-xl font-bold text-tinta"
                  >
                    Faltando no mercado
                  </h2>
                  {canManageGroceries && (
                    <Link
                      to={paths.mercado}
                      className="inline-flex min-h-11 items-center gap-1 text-sm font-bold text-tomate-escuro hover:underline underline-offset-2"
                    >
                      <span>Ver mercado</span>
                      <ArrowRight aria-hidden="true" className="size-4" />
                    </Link>
                  )}
                </div>

                {unpurchasedGroceries.length === 0 ? (
                  <EmptyState
                    icon={<ShoppingBasket />}
                    title="Nada faltando no mercado"
                    description="Quando alguém anotar um item, ele aparece aqui."
                  />
                ) : (
                  <ul className="divide-y divide-linha rounded-[20px] bg-superficie px-4">
                    {unpurchasedGroceries.map((item) => {
                      const assigneeId =
                        item.assigneeId ?? item.assignee?.id ?? null;
                      const assigneeName = item.assignee?.name ?? null;
                      const isFree = !assigneeId;
                      const isMine = Boolean(user?.id && assigneeId === user.id);

                      return (
                        <li
                          key={item.id}
                          className="flex min-h-12 flex-wrap items-center justify-between gap-3 py-2.5"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="text-[15px] font-semibold text-tinta">
                              {item.itemName}
                              <span className="ml-1.5 text-sm font-medium text-legenda tabular-nums">
                                × {item.quantity}
                              </span>
                            </p>
                          </div>

                          {isFree ? (
                            canManageGroceries ? (
                              <Button
                                size="sm"
                                variant="secondary"
                                loading={assigningItemId === item.id}
                                disabled={assignGroceryMutation.isPending}
                                onClick={() => handleAssignGrocery(item.id)}
                              >
                                Eu compro
                              </Button>
                            ) : (
                              <StatusChip tone="neutro">
                                Sem responsável
                              </StatusChip>
                            )
                          ) : (
                            <StatusChip tone={isMine ? 'feito' : 'neutro'}>
                              {isMine
                                ? 'Você vai comprar'
                                : assigneeName
                                  ? `${assigneeName} vai comprar`
                                  : 'Assumido'}
                            </StatusChip>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
