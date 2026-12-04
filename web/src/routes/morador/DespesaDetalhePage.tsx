import { zodResolver } from '@hookform/resolvers/zod';
import {
  ArrowLeft,
  Calendar,
  Check,
  Download,
  Edit3,
  Paperclip,
  Receipt,
  Repeat,
  Scale,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import {
  createAmountsByUser,
  daysUntilDue,
  downloadExpenseAttachment,
  formatBRL,
  formatLocalDate,
  formatUtcDateTime,
  fromCents,
  hasOtherMemberPayments,
  isPaymentOnTime,
  toCents,
  useConfirmReceivedMutation,
  useDeleteExpenseMutation,
  useExpensesQuery,
  useNotReceivedMutation,
  usePayExpenseMutation,
  useProposeSplitMutation,
  useUpdateExpenseMutation,
  useUpdateRecurrenceMutation,
  useVoteSplitMutation,
  type ExpenseSplit,
  type ProposeSplitPayload,
  type SplitVote,
} from '../../api/expenses';
import { useHouseDetailQuery } from '../../api/houses';
import { useSession } from '../../auth/SessionContext';
import {
  Alert,
  Avatar,
  Button,
  Counter,
  Dialog,
  EmptyState,
  Panel,
  StatusChip,
  Switch,
  useToast,
} from '../../components';
import { paths } from '../paths';
import { CustomSplitEditor } from './CustomSplitEditor';
import {
  formatCentsForInput,
  moneyInputError,
  parseBRLToCents,
} from './moneyInput';

const editExpenseSchema = z.object({
  title: z.string().trim().min(1, 'Informe um título para a despesa.'),
  totalAmount: z.string().superRefine((val, ctx) => {
    const message = moneyInputError(val);
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  }),
  dueDate: z.string().min(1, 'Escolha a data de vencimento.'),
  paidById: z.string().min(1, 'Escolha quem pagou.'),
});

type EditExpenseFormValues = z.infer<typeof editExpenseSchema>;

/** O Counter aceita fração digitada; dia da recorrência é sempre inteiro 1–31. */
function toRecurringDay(value: number): number {
  return Math.min(31, Math.max(1, Math.round(value)));
}

/** "Conta de luz" → "conta-de-luz" (nome do arquivo baixado). */
function toFileSlug(title: string): string {
  const slug = title
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return slug || 'despesa';
}

/** Dispara o download do `blob` por object URL e revoga a URL em seguida. */
function saveBlobAsFile(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.rel = 'noopener';
  link.style.display = 'none';
  document.body.appendChild(link);
  try {
    link.click();
  } finally {
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 0);
  }
}

export function DespesaDetalhePage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const { user } = useSession();
  const toast = useToast();
  const houseId = user?.houseId ?? '';
  const currentUserId = user?.id ?? '';

  const expensesQuery = useExpensesQuery(houseId);
  const houseQuery = useHouseDetailQuery(houseId || undefined);

  const payMutation = usePayExpenseMutation(houseId);
  const confirmReceivedMutation = useConfirmReceivedMutation(houseId);
  const notReceivedMutation = useNotReceivedMutation(houseId);
  const proposeSplitMutation = useProposeSplitMutation(houseId);
  const voteSplitMutation = useVoteSplitMutation(houseId);
  const updateExpenseMutation = useUpdateExpenseMutation(houseId);
  const deleteExpenseMutation = useDeleteExpenseMutation(houseId);
  const recurrenceMutation = useUpdateRecurrenceMutation(houseId);

  const expense = useMemo(
    () => (expensesQuery.data ?? []).find((e) => e.id === id),
    [expensesQuery.data, id],
  );

  const [showSplitEditor, setShowSplitEditor] = useState(false);
  const [notReceivedTarget, setNotReceivedTarget] =
    useState<ExpenseSplit | null>(null);
  const [editPanelOpen, setEditPanelOpen] = useState(false);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [notReceivedError, setNotReceivedError] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);
  const [downloadingAttachment, setDownloadingAttachment] = useState(false);

  const [recActive, setRecActive] = useState(false);
  const [recDay, setRecDay] = useState(5);
  const syncedExpenseIdRef = useRef<string | null>(null);

  useEffect(() => {
    const expenseId = expense?.id ?? null;
    if (!expense || !expenseId) {
      syncedExpenseIdRef.current = null;
      return;
    }
    if (syncedExpenseIdRef.current !== expenseId) {
      syncedExpenseIdRef.current = expenseId;
      setRecActive(expense.recurrenceActive);
      setRecDay(expense.recurringDay ?? 5);
    }
  }, [expense]);

  const editForm = useForm<EditExpenseFormValues>({
    resolver: zodResolver(editExpenseSchema),
    defaultValues: {
      title: '',
      totalAmount: '',
      dueDate: '',
      paidById: '',
    },
  });

  const openEditPanel = () => {
    if (!expense) return;
    setEditError(null);
    editForm.reset({
      title: expense.title,
      totalAmount: formatCentsForInput(toCents(expense.totalAmount)),
      dueDate: expense.dueDate.slice(0, 10),
      paidById: expense.paidBy?.id ?? currentUserId,
    });
    setEditPanelOpen(true);
  };

  if (expensesQuery.isLoading) {
    return (
      <section className="space-y-4">
        <Link
          to={paths.contas}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-texto-suave hover:text-tinta"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Voltar para Contas
        </Link>
        <div className="rounded-[24px] bg-superficie p-6 text-sm text-legenda">
          Carregando detalhes da despesa...
        </div>
      </section>
    );
  }

  if (expensesQuery.isError) {
    return (
      <section className="space-y-4">
        <Link
          to={paths.contas}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-texto-suave hover:text-tinta"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Voltar para Contas
        </Link>
        <Alert
          tone="atrasado"
          title="Não foi possível carregar a despesa agora"
          description="Confira sua conexão e tente novamente."
          action={{
            label: 'Tentar de novo',
            onClick: () => {
              void expensesQuery.refetch();
            },
          }}
        />
      </section>
    );
  }

  if (!expense) {
    return (
      <section className="space-y-4">
        <Link
          to={paths.contas}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-texto-suave hover:text-tinta"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Voltar para Contas
        </Link>
        <EmptyState
          icon={<Receipt />}
          title="Despesa não encontrada"
          description="Ela pode ter sido excluída ou o endereço está incorreto."
          action={
            <Button variant="primary" asChild>
              <Link to={paths.contas}>Voltar para Contas</Link>
            </Button>
          }
        />
      </section>
    );
  }

  const isPayer = expense.paidBy?.id === currentUserId;
  const isCreator = expense.createdById === currentUserId;
  const canEditOrDelete =
    isCreator || (expense.createdById === null && Boolean(user?.isHouseAdmin));
  const canManageRecurrence = isCreator || Boolean(user?.isHouseAdmin);
  const lockedByPayments = hasOtherMemberPayments(expense);
  const isOverdue = daysUntilDue(expense.dueDate) < 0;

  const participants = expense.splits.map((s) => ({
    userId: s.userId,
    name: s.userName ?? 'Morador',
  }));
  const initialSplitAmounts = createAmountsByUser(
    expense.splits.map((s) => [s.userId, s.amountDue] as const),
  );
  const houseMembers = houseQuery.data?.members ?? [];

  const handlePayOwn = async () => {
    setActionError(null);
    try {
      await payMutation.mutateAsync(expense.id);
      const earnedPoints = isPaymentOnTime(expense.dueDate) && !isPayer;
      toast.show({
        message: earnedPoints
          ? 'Pagamento registrado! +10 pontos por pagar até o vencimento.'
          : 'Pagamento registrado! Aguardando confirmação de quem pagou.',
        tone: earnedPoints ? 'feito' : 'neutro',
      });
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Não foi possível registrar seu pagamento.',
      );
    }
  };

  const handleConfirmReceived = async (split: ExpenseSplit) => {
    setActionError(null);
    try {
      await confirmReceivedMutation.mutateAsync({
        expenseId: expense.id,
        splitId: split.id,
      });
      toast.show({
        message: `Recebimento de ${split.userName ?? 'morador'} confirmado!`,
        tone: 'feito',
      });
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Não foi possível confirmar o recebimento.',
      );
    }
  };

  const handleConfirmNotReceived = async () => {
    if (!notReceivedTarget) return;
    setNotReceivedError(null);
    try {
      await notReceivedMutation.mutateAsync({
        expenseId: expense.id,
        splitId: notReceivedTarget.id,
      });
      toast.show({
        message: `Parcela de ${notReceivedTarget.userName ?? 'morador'} reaberta como não recebida.`,
        tone: 'neutro',
      });
      setNotReceivedTarget(null);
      setNotReceivedError(null);
    } catch (error) {
      setNotReceivedError(
        error instanceof Error
          ? error.message
          : 'Não foi possível reabrir a parcela.',
      );
      throw error;
    }
  };

  const handleProposeSplit = async (payload: ProposeSplitPayload) => {
    setActionError(null);
    try {
      await proposeSplitMutation.mutateAsync({
        expenseId: expense.id,
        payload,
      });
      setShowSplitEditor(false);
      toast.show({
        message: 'Proposta de divisão enviada para votação da casa.',
        tone: 'feito',
      });
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Não foi possível enviar a proposta de divisão.',
      );
    }
  };

  const handleVoteSplit = async (vote: SplitVote) => {
    setActionError(null);
    try {
      const updated = await voteSplitMutation.mutateAsync({
        expenseId: expense.id,
        vote,
      });
      if (updated.splitType === 'CUSTOM_APPROVED') {
        toast.show({
          message: 'Proposta aprovada! A nova divisão já está valendo.',
          tone: 'feito',
        });
      } else if (updated.splitType === 'EQUAL') {
        toast.show({
          message: 'Proposta rejeitada. A divisão anterior foi mantida.',
          tone: 'neutro',
        });
      } else {
        toast.show({
          message: 'Seu voto foi registrado. Aguardando os demais moradores.',
          tone: 'neutro',
        });
      }
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Não foi possível registrar seu voto.',
      );
    }
  };

  const handleDownloadAttachment = async () => {
    setActionError(null);
    setDownloadingAttachment(true);
    try {
      const { blob, extension } = await downloadExpenseAttachment(
        houseId,
        expense.id,
      );
      saveBlobAsFile(blob, `comprovante-${toFileSlug(expense.title)}.${extension}`);
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Não foi possível baixar o comprovante.',
      );
    } finally {
      setDownloadingAttachment(false);
    }
  };

  const handleEditSubmit = editForm.handleSubmit(async (values) => {
    setEditError(null);
    const totalCents = parseBRLToCents(values.totalAmount);
    if (totalCents === null || totalCents <= 0) {
      setEditError(moneyInputError(values.totalAmount) ?? 'Confira o valor total.');
      return;
    }
    try {
      await updateExpenseMutation.mutateAsync({
        expenseId: expense.id,
        payload: {
          title: values.title,
          totalAmount: fromCents(totalCents),
          dueDate: values.dueDate,
          paidById: values.paidById,
          recurrenceActive: expense.recurrenceActive,
          recurringDay: expense.recurringDay,
        },
      });
      setEditPanelOpen(false);
      toast.show({ message: 'Despesa atualizada.', tone: 'feito' });
    } catch (error) {
      setEditError(
        error instanceof Error
          ? error.message
          : 'Não foi possível salvar as alterações.',
      );
    }
  });

  const handleDeleteConfirm = async () => {
    setDeleteError(null);
    try {
      await deleteExpenseMutation.mutateAsync(expense.id);
      toast.show({ message: 'Despesa excluída.', tone: 'neutro' });
      navigate(paths.contas, { replace: true });
    } catch (error) {
      setDeleteError(
        error instanceof Error
          ? error.message
          : 'Não foi possível excluir a despesa.',
      );
      throw error;
    }
  };

  const handleSaveRecurrence = async () => {
    setActionError(null);
    const nextDay = recActive ? toRecurringDay(recDay) : expense.recurringDay;
    try {
      await recurrenceMutation.mutateAsync({
        expenseId: expense.id,
        payload: {
          active: recActive,
          day: nextDay,
        },
      });
      toast.show({
        message: recActive
          ? `Recorrência salva para todo dia ${nextDay}.`
          : 'Repetição mensal pausada.',
        tone: 'feito',
      });
    } catch (error) {
      setActionError(
        error instanceof Error
          ? error.message
          : 'Não foi possível salvar a recorrência.',
      );
    }
  };

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Link
          to={paths.contas}
          className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-texto-suave hover:text-tinta"
        >
          <ArrowLeft aria-hidden="true" className="size-4" />
          Voltar para Contas
        </Link>

        {canEditOrDelete && (
          <div className="flex items-center gap-2">
            <Button
              variant="secondary"
              size="sm"
              disabled={lockedByPayments}
              onClick={openEditPanel}
            >
              <Edit3 aria-hidden="true" className="size-4" />
              Editar
            </Button>
            <Button
              variant="ghost"
              size="sm"
              disabled={lockedByPayments}
              onClick={() => {
                setDeleteError(null);
                setDeleteDialogOpen(true);
              }}
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Excluir
            </Button>
          </div>
        )}
      </div>

      {actionError && (
        <Alert tone="atrasado" title={actionError} />
      )}

      {canEditOrDelete && lockedByPayments && (
        <Alert
          tone="neutro"
          title="Edição e exclusão bloqueadas"
          description="Esta despesa já tem pagamentos de outros moradores registrados. Você ainda pode ajustar a recorrência mensal abaixo."
        />
      )}

      {/* Cabeçalho da despesa */}
      <header className="rounded-[28px] border border-linha bg-superficie p-5 sm:p-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusChip
                tone={
                  expense.splitType === 'CUSTOM_PENDING'
                    ? 'pontos'
                    : expense.splitType === 'CUSTOM_APPROVED'
                      ? 'neutro'
                      : 'neutro'
                }
              >
                {expense.splitType === 'CUSTOM_PENDING'
                  ? 'Proposta de divisão pendente'
                  : expense.splitType === 'CUSTOM_APPROVED'
                    ? 'Divisão personalizada'
                    : 'Divisão igual'}
              </StatusChip>
              {expense.recurrenceActive && expense.recurringDay && (
                <StatusChip tone="neutro">
                  <Repeat aria-hidden="true" className="size-3.5" />
                  Todo dia {expense.recurringDay}
                </StatusChip>
              )}
              {expense.hasAttachment && (
                <StatusChip tone="neutro">
                  <Paperclip aria-hidden="true" className="size-3.5" />
                  Com comprovante
                </StatusChip>
              )}
            </div>
            <h1 className="text-[26px] font-extrabold tracking-tight text-tinta sm:text-[30px]">
              {expense.title}
            </h1>
            <div className="flex flex-wrap items-center gap-4 text-sm font-semibold text-texto-suave">
              <span className="inline-flex items-center gap-1.5">
                <Calendar aria-hidden="true" className="size-4 text-tomate" />
                Vence em {formatLocalDate(expense.dueDate)}
              </span>
              {expense.paidBy && (
                <span className="inline-flex items-center gap-2">
                  <Avatar name={expense.paidBy.name} size="sm" />
                  Pago por <strong className="text-tinta">{expense.paidBy.name}</strong>
                </span>
              )}
            </div>
            {expense.hasAttachment && (
              <div className="pt-1">
                <Button
                  variant="secondary"
                  size="sm"
                  loading={downloadingAttachment}
                  onClick={() => void handleDownloadAttachment()}
                >
                  {!downloadingAttachment && (
                    <Download aria-hidden="true" className="size-4" />
                  )}
                  Baixar comprovante
                </Button>
              </div>
            )}
          </div>

          <div className="text-left sm:text-right">
            <p className="text-xs font-bold uppercase tracking-wide text-legenda">
              Valor total
            </p>
            <p className="text-[30px] font-extrabold leading-tight tracking-tight text-tinta">
              {formatBRL(expense.totalAmount)}
            </p>
          </div>
        </div>
      </header>

      {/* Proposta de divisão pendente */}
      {expense.splitType === 'CUSTOM_PENDING' && (
        <section
          aria-labelledby="proposta-heading"
          className="space-y-4 rounded-[28px] border border-pontos-borda bg-pontos-fundo p-5"
        >
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2
                id="proposta-heading"
                className="text-lg font-extrabold text-tinta"
              >
                Proposta de divisão em votação
              </h2>
              <p className="text-sm text-texto-suave">
                Compare os valores atuais com os valores propostos e envie seu
                voto.
              </p>
            </div>
          </div>

          <ul className="space-y-2">
            {expense.splits.map((split) => (
              <li
                key={split.id}
                className="flex items-center justify-between gap-3 rounded-2xl bg-fundo px-4 py-2.5 text-sm"
              >
                <span className="font-bold text-tinta">
                  {split.userName ?? 'Morador'}
                </span>
                <span className="font-semibold text-texto-suave">
                  {formatBRL(split.amountDue)} →{' '}
                  <strong className="text-tinta">
                    {formatBRL(split.proposedAmountDue ?? split.amountDue)}
                  </strong>
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-wrap gap-2">
            <Button
              variant="primary"
              loading={voteSplitMutation.isPending}
              onClick={() => void handleVoteSplit('APPROVE')}
            >
              <ThumbsUp aria-hidden="true" className="size-4" />
              Aprovar proposta
            </Button>
            <Button
              variant="secondary"
              loading={voteSplitMutation.isPending}
              onClick={() => void handleVoteSplit('REJECT')}
            >
              <ThumbsDown aria-hidden="true" className="size-4" />
              Rejeitar proposta
            </Button>
          </div>
        </section>
      )}

      {/* Parcelas */}
      <section aria-labelledby="parcelas-heading" className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2
            id="parcelas-heading"
            className="text-lg font-extrabold text-tinta"
          >
            Parcelas por morador
          </h2>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowSplitEditor((open) => !open)}
          >
            <Scale aria-hidden="true" className="size-4" />
            {showSplitEditor
              ? 'Fechar editor de divisão'
              : 'Propor divisão personalizada'}
          </Button>
        </div>

        <ul className="space-y-3">
          {expense.splits.map((split) => {
            const isOwnSplit = split.userId === currentUserId;
            const isExempt = split.amountDue === 0;
            const confirmedTime = formatUtcDateTime(split.receivedConfirmedAt);
            const paidTime = formatUtcDateTime(split.paidAt);

            const canMarkPaid =
              isOwnSplit && !split.isPaid && !isExempt && !isPayer;
            const canConfirmOrReject =
              isPayer &&
              !isOwnSplit &&
              !isExempt &&
              split.isPaid &&
              !split.receivedConfirmedAt;

            return (
              <li
                key={split.id}
                className="flex flex-col gap-3 rounded-[24px] border border-linha bg-fundo p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex items-center gap-3">
                  <Avatar name={split.userName ?? 'Morador'} size="md" />
                  <div>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-base font-bold text-tinta">
                        {split.userName ?? 'Morador'}
                      </span>
                      {isOwnSplit && (
                        <StatusChip tone="neutro">Você</StatusChip>
                      )}
                      {expense.paidBy?.id === split.userId && (
                        <StatusChip tone="pontos">Pagou a conta</StatusChip>
                      )}
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-2">
                      {isExempt ? (
                        <StatusChip tone="neutro">Isento (R$ 0,00)</StatusChip>
                      ) : split.isPaid && split.receivedConfirmedAt ? (
                        <>
                          <StatusChip tone="feito">
                            Pago e confirmado
                          </StatusChip>
                          {confirmedTime && (
                            <span className="text-xs text-legenda">
                              em {confirmedTime}
                            </span>
                          )}
                        </>
                      ) : split.isPaid ? (
                        <>
                          <StatusChip tone="vence-logo">
                            Aguardando confirmação
                          </StatusChip>
                          {paidTime && (
                            <span className="text-xs text-legenda">
                              marcado em {paidTime}
                            </span>
                          )}
                        </>
                      ) : (
                        <StatusChip
                          tone={isOverdue ? 'atrasado' : 'vence-logo'}
                        >
                          Em aberto
                        </StatusChip>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 sm:justify-end">
                  <span className="text-lg font-extrabold text-tinta">
                    {formatBRL(split.amountDue)}
                  </span>

                  {canMarkPaid && (
                    <Button
                      variant="primary"
                      size="sm"
                      loading={payMutation.isPending}
                      onClick={() => void handlePayOwn()}
                    >
                      <Check aria-hidden="true" className="size-4" />
                      Paguei
                    </Button>
                  )}

                  {canConfirmOrReject && (
                    <div className="flex items-center gap-2">
                      <Button
                        variant="primary"
                        size="sm"
                        loading={confirmReceivedMutation.isPending}
                        onClick={() => void handleConfirmReceived(split)}
                      >
                        <Check aria-hidden="true" className="size-4" />
                        Recebi
                      </Button>
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={notReceivedMutation.isPending}
                        onClick={() => {
                          setNotReceivedError(null);
                          setNotReceivedTarget(split);
                        }}
                      >
                        <X aria-hidden="true" className="size-4" />
                        Não recebi
                      </Button>
                    </div>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {showSplitEditor && (
        <CustomSplitEditor
          totalAmount={expense.totalAmount}
          participants={participants}
          payerId={expense.paidBy?.id ?? null}
          initialAmounts={initialSplitAmounts}
          onSubmit={handleProposeSplit}
          submitting={proposeSplitMutation.isPending}
        />
      )}

      {/* Controle de recorrência mensal (acessível mesmo com parcelas pagas para criador ou admin) */}
      <section
        aria-labelledby="recorrencia-heading"
        className="space-y-4 rounded-[28px] border border-linha bg-superficie p-5"
      >
        <div className="flex items-center gap-2">
          <Repeat aria-hidden="true" className="size-5 text-tomate" />
          <h2
            id="recorrencia-heading"
            className="text-lg font-extrabold text-tinta"
          >
            Repetição mensal
          </h2>
        </div>

        {canManageRecurrence ? (
          <div className="space-y-4">
            <Switch
              label="Repetir todo mês"
              description="Vale para os próximos meses, mesmo se parcelas deste mês já foram pagas."
              checked={recActive}
              onCheckedChange={setRecActive}
            />
            {recActive && (
              <div className="space-y-1.5">
                <Counter
                  label="Dia do mês"
                  min={1}
                  max={31}
                  value={recDay}
                  onChange={(value) => setRecDay(toRecurringDay(value))}
                />
                <p className="text-xs text-legenda">
                  Dias 29 a 31 caem no último dia em meses mais curtos.
                </p>
              </div>
            )}
            <div>
              <Button
                variant="secondary"
                loading={recurrenceMutation.isPending}
                onClick={() => void handleSaveRecurrence()}
              >
                Salvar recorrência
              </Button>
            </div>
          </div>
        ) : (
          <p className="text-sm text-texto-suave">
            {expense.recurrenceActive && expense.recurringDay
              ? `Esta despesa se repete todo dia ${expense.recurringDay} de cada mês.`
              : 'Esta despesa não tem repetição mensal ativa.'}
          </p>
        )}
      </section>

      {/* Dialog de confirmação "Não recebi" */}
      <Dialog
        open={Boolean(notReceivedTarget)}
        onOpenChange={(open) => {
          if (!open) {
            setNotReceivedTarget(null);
            setNotReceivedError(null);
          }
        }}
        title="Marcar como não recebido?"
        description={
          notReceivedTarget
            ? `A parcela de ${notReceivedTarget.userName ?? 'morador'} (${formatBRL(notReceivedTarget.amountDue)}) voltará a ficar em aberto e eventuais +10 pontos concedidos por esse pagamento serão estornados.`
            : undefined
        }
        confirmLabel="Confirmar não recebimento"
        tone="danger"
        loading={notReceivedMutation.isPending}
        onConfirm={handleConfirmNotReceived}
      >
        {notReceivedError && <Alert tone="atrasado" title={notReceivedError} />}
      </Dialog>

      {/* Dialog de exclusão */}
      <Dialog
        open={deleteDialogOpen}
        onOpenChange={(open) => {
          setDeleteDialogOpen(open);
          if (!open) setDeleteError(null);
        }}
        title="Excluir despesa?"
        description={`"${expense.title}" e todas as parcelas dela serão removidas da casa.`}
        confirmLabel="Excluir despesa"
        tone="danger"
        loading={deleteExpenseMutation.isPending}
        onConfirm={handleDeleteConfirm}
      >
        {deleteError && <Alert tone="atrasado" title={deleteError} />}
      </Dialog>

      {/* Painel lateral / folha de edição */}
      <Panel
        open={editPanelOpen}
        onOpenChange={setEditPanelOpen}
        title="Editar despesa"
        description="Ajuste os dados enquanto nenhum outro morador marcou pagamento."
      >
        <form onSubmit={handleEditSubmit} className="space-y-4">
          {editError && <Alert tone="atrasado" title={editError} />}

          <div className="space-y-1.5">
            <label
              htmlFor="edit-expense-title"
              className="text-sm font-semibold text-tinta"
            >
              Título
            </label>
            <input
              id="edit-expense-title"
              type="text"
              {...editForm.register('title')}
              className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-[15px] font-medium text-tinta focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
            />
            {editForm.formState.errors.title && (
              <p className="text-xs font-semibold text-atrasado-texto">
                {editForm.formState.errors.title.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="edit-expense-amount"
              className="text-sm font-semibold text-tinta"
            >
              Valor total (R$)
            </label>
            <input
              id="edit-expense-amount"
              type="text"
              inputMode="decimal"
              {...editForm.register('totalAmount')}
              className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-[15px] font-medium text-tinta focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
            />
            {editForm.formState.errors.totalAmount && (
              <p className="text-xs font-semibold text-atrasado-texto">
                {editForm.formState.errors.totalAmount.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="edit-expense-due"
              className="text-sm font-semibold text-tinta"
            >
              Data de vencimento
            </label>
            <input
              id="edit-expense-due"
              type="date"
              {...editForm.register('dueDate')}
              className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-[15px] font-medium text-tinta focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
            />
            {editForm.formState.errors.dueDate && (
              <p className="text-xs font-semibold text-atrasado-texto">
                {editForm.formState.errors.dueDate.message}
              </p>
            )}
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="edit-expense-payer"
              className="text-sm font-semibold text-tinta"
            >
              Quem pagou
            </label>
            <select
              id="edit-expense-payer"
              {...editForm.register('paidById')}
              className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-[15px] font-medium text-tinta focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
            >
              {(houseMembers.length > 0
                ? houseMembers
                : participants.map((p) => ({ id: p.userId, name: p.name }))
              ).map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                </option>
              ))}
            </select>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button
              variant="secondary"
              onClick={() => setEditPanelOpen(false)}
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="primary"
              loading={updateExpenseMutation.isPending}
            >
              Salvar alterações
            </Button>
          </div>
        </form>
      </Panel>
    </section>
  );
}
