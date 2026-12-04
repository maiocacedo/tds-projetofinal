import {
  Check,
  ChevronRight,
  Plus,
  Receipt,
  Repeat,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  daysUntilDue,
  formatBRL,
  formatLocalDate,
  fromCents,
  isPaymentOnTime,
  toCents,
  useExpensesQuery,
  useExpenseSummaryQuery,
  usePayExpenseMutation,
  type Expense,
} from '../../api/expenses';
import { useSession } from '../../auth/SessionContext';
import {
  Alert,
  Avatar,
  Button,
  EmptyState,
  StatusChip,
  useToast,
} from '../../components';
import { buildPath, paths } from '../paths';
import { ExpensesDesktopTable } from './ExpensesDesktopTable';

export function ContasPage() {
  const { user } = useSession();
  const toast = useToast();
  const houseId = user?.houseId ?? '';

  const expensesQuery = useExpensesQuery(houseId);
  const summaryQuery = useExpenseSummaryQuery(houseId);
  const payMutation = usePayExpenseMutation(houseId);
  const [payingExpenseId, setPayingExpenseId] = useState<string | null>(null);

  const expenses = expensesQuery.data ?? [];
  const summary = summaryQuery.data;
  const currentUserId = user?.id ?? '';

  // Soma em centavos inteiros: o total bate com a soma das linhas exibidas.
  const totalIOwe = fromCents(
    (summary?.myDebts ?? []).reduce((acc, item) => acc + toCents(item.amount), 0),
  );
  const totalOwedToMe = fromCents(
    (summary?.owedToMe ?? []).reduce((acc, item) => acc + toCents(item.amount), 0),
  );

  // Princípio 2: o mais importante primeiro — alertas de contas atrasadas ou vencendo logo.
  const urgentExpenses = expenses.filter((expense) => {
    const mySplit = expense.splits.find((s) => s.userId === currentUserId);
    if (!mySplit || mySplit.isPaid || mySplit.amountDue <= 0) return false;
    if (expense.paidBy?.id === currentUserId) return false;
    return daysUntilDue(expense.dueDate) <= 3;
  });

  const handleQuickPay = async (expense: Expense) => {
    setPayingExpenseId(expense.id);
    try {
      await payMutation.mutateAsync(expense.id);
      const earnedPoints =
        isPaymentOnTime(expense.dueDate) &&
        expense.paidBy?.id !== currentUserId;
      toast.show({
        message: earnedPoints
          ? 'Pagamento registrado! +10 pontos por pagar até o vencimento.'
          : 'Pagamento registrado! Aguardando confirmação de quem pagou.',
        tone: earnedPoints ? 'feito' : 'neutro',
      });
    } catch (error) {
      toast.show({
        message:
          error instanceof Error
            ? error.message
            : 'Não foi possível registrar o pagamento.',
        tone: 'atrasado',
      });
    } finally {
      setPayingExpenseId(null);
    }
  };

  const isLoading = expensesQuery.isLoading || summaryQuery.isLoading;
  const hasError = expensesQuery.isError || summaryQuery.isError;

  return (
    <section className="space-y-6">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-[26px] font-extrabold tracking-tight text-tinta sm:text-[30px]">
            Contas
          </h1>
          <p className="text-[15px] text-texto-suave">
            {user?.houseName ?? 'Sua casa'} · quanto você deve, quem te deve e
            transparência da república.
          </p>
        </div>
        <Button variant="primary" asChild>
          <Link to={paths.novaDespesa}>
            <Plus aria-hidden="true" className="size-4" />
            Nova despesa
          </Link>
        </Button>
      </header>

      {hasError && (
        <Alert
          tone="atrasado"
          title="Não foi possível carregar as contas agora"
          description="Confira sua conexão e tente novamente."
          action={{
            label: 'Tentar de novo',
            onClick: () => {
              void expensesQuery.refetch();
              void summaryQuery.refetch();
            },
          }}
        />
      )}

      {urgentExpenses.length > 0 && (
        <div className="space-y-2.5">
          {urgentExpenses.map((expense) => {
            const days = daysUntilDue(expense.dueDate);
            const mySplit = expense.splits.find(
              (s) => s.userId === currentUserId,
            );
            const overdue = days < 0;
            return (
              <Alert
                key={expense.id}
                tone={overdue ? 'atrasado' : 'vence-logo'}
                title={
                  overdue
                    ? `${expense.title} está atrasada (${formatBRL(mySplit?.amountDue ?? 0)})`
                    : `${expense.title} vence em breve (${formatLocalDate(expense.dueDate)})`
                }
                description={`Você deve ${formatBRL(mySplit?.amountDue ?? 0)} para ${expense.paidBy?.name ?? 'a casa'}.`}
                action={{
                  label: 'Paguei',
                  onClick: () => void handleQuickPay(expense),
                }}
              />
            );
          })}
        </div>
      )}

      {/* Resumo por credor: Você deve + Te devem */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="rounded-[28px] bg-tomate p-5 text-fundo">
          <p className="text-sm font-bold text-fundo">Você deve</p>
          <p className="mt-1 text-[30px] font-extrabold leading-tight tracking-tight">
            {formatBRL(totalIOwe)}
          </p>
          {isLoading ? (
            <p className="mt-3 text-sm text-fundo">Carregando resumo...</p>
          ) : (summary?.myDebts.length ?? 0) === 0 ? (
            <p className="mt-3 text-sm font-medium text-fundo">
              Tudo em dia! Você não tem dívidas em aberto.
            </p>
          ) : (
            <ul className="mt-3 space-y-1.5" aria-label="Suas dívidas por credor">
              {summary?.myDebts.map((debt) => (
                <li
                  key={debt.creditorId}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-tomate-escuro px-3.5 py-2 text-sm font-semibold"
                >
                  <span>Para {debt.creditorName ?? 'Morador'}</span>
                  <span className="font-extrabold">
                    {formatBRL(debt.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="rounded-[28px] border border-linha bg-superficie p-5 text-tinta">
          <p className="text-sm font-bold text-texto-suave">Te devem</p>
          <p className="mt-1 text-[30px] font-extrabold leading-tight tracking-tight text-tinta">
            {formatBRL(totalOwedToMe)}
          </p>
          {isLoading ? (
            <p className="mt-3 text-sm text-legenda">Carregando resumo...</p>
          ) : (summary?.owedToMe.length ?? 0) === 0 ? (
            <p className="mt-3 text-sm text-texto-suave">
              Ninguém te deve no momento.
            </p>
          ) : (
            <ul className="mt-3 space-y-1.5" aria-label="Valores que te devem">
              {summary?.owedToMe.map((item) => (
                <li
                  key={item.debtorId}
                  className="flex items-center justify-between gap-2 rounded-2xl bg-fundo px-3.5 py-2 text-sm font-semibold"
                >
                  <span>{item.debtorName ?? 'Morador'} te deve</span>
                  <span className="font-extrabold text-tinta">
                    {formatBRL(item.amount)}
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Transparência por morador */}
      <section
        aria-labelledby="transparencia-heading"
        className="space-y-3 rounded-[28px] border border-linha bg-superficie p-5"
      >
        <div className="flex items-center gap-2">
          <Users aria-hidden="true" className="size-5 text-tomate" />
          <h2
            id="transparencia-heading"
            className="text-lg font-extrabold text-tinta"
          >
            Transparência da casa
          </h2>
        </div>

        {isLoading ? (
          <p className="text-sm text-legenda">Carregando moradores...</p>
        ) : (summary?.members.length ?? 0) === 0 ? (
          <p className="text-sm text-texto-suave">
            Ainda não há parcelas lançadas nesta casa.
          </p>
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {summary?.members.map((member) => (
              <div
                key={member.userId}
                className="flex items-center justify-between gap-3 rounded-[20px] border border-linha bg-fundo p-3.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <Avatar name={member.name ?? 'Morador'} size="sm" />
                  <div className="min-w-0">
                    <p className="truncate text-[15px] font-bold text-tinta">
                      {member.name ?? 'Morador'}
                    </p>
                    <p className="text-xs font-semibold text-legenda">
                      {member.paidCount} de {member.totalCount} pagas
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right">
                  {member.openAmount > 0 ? (
                    <StatusChip tone="vence-logo">
                      {formatBRL(member.openAmount)} em aberto
                    </StatusChip>
                  ) : (
                    <StatusChip tone="feito">Em dia</StatusChip>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Despesas: Tabela TanStack no desktop + cards no celular */}
      <section aria-labelledby="despesas-heading" className="space-y-4">
        <h2
          id="despesas-heading"
          className="text-lg font-extrabold text-tinta"
        >
          Despesas da casa
        </h2>

        {isLoading ? (
          <div className="rounded-[24px] bg-superficie p-6 text-sm text-legenda">
            Carregando despesas...
          </div>
        ) : expenses.length === 0 ? (
          <EmptyState
            icon={<Receipt />}
            title="Nenhuma despesa lançada ainda"
            description="Lance a primeira conta da casa para dividir com todo mundo sem planilha."
            action={
              <Button variant="primary" asChild>
                <Link to={paths.novaDespesa}>Nova despesa</Link>
              </Button>
            }
          />
        ) : (
          <>
            {/* Desktop: TanStack Table */}
            <div className="hidden md:block">
              <ExpensesDesktopTable
                expenses={expenses}
                currentUserId={currentUserId}
                onQuickPay={(expense) => void handleQuickPay(expense)}
                payingExpenseId={payingExpenseId}
              />
            </div>

            {/* Celular: lista de cartões */}
            <ul className="space-y-3 md:hidden" aria-label="Lista de despesas">
              {expenses.map((expense) => {
                const mySplit = expense.splits.find(
                  (s) => s.userId === currentUserId,
                );
                const canQuickPay =
                  mySplit !== undefined &&
                  !mySplit.isPaid &&
                  mySplit.amountDue > 0 &&
                  expense.paidBy?.id !== currentUserId;
                const overdue =
                  Boolean(mySplit && !mySplit.isPaid) &&
                  daysUntilDue(expense.dueDate) < 0;

                return (
                  <li
                    key={expense.id}
                    className="rounded-[24px] border border-linha bg-superficie p-4"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <Link
                          to={buildPath.despesaDetalhe(expense.id)}
                          className="inline-flex min-h-11 items-center gap-1 text-base font-extrabold text-tinta hover:text-tomate-escuro"
                        >
                          <span className="truncate">{expense.title}</span>
                          <ChevronRight
                            aria-hidden="true"
                            className="size-4 shrink-0"
                          />
                        </Link>
                        <p className="mt-0.5 text-xs font-semibold text-legenda">
                          Pago por {expense.paidBy?.name ?? '—'} · Vence em{' '}
                          {formatLocalDate(expense.dueDate)}
                        </p>
                      </div>
                      <span className="shrink-0 text-base font-extrabold text-tinta">
                        {formatBRL(expense.totalAmount)}
                      </span>
                    </div>

                    <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {mySplit && mySplit.amountDue === 0 ? (
                          <StatusChip tone="neutro">Isento</StatusChip>
                        ) : mySplit && mySplit.isPaid && mySplit.receivedConfirmedAt ? (
                          <StatusChip tone="feito">Pago e confirmado</StatusChip>
                        ) : mySplit && mySplit.isPaid ? (
                          <StatusChip tone="vence-logo">
                            Aguardando confirmação
                          </StatusChip>
                        ) : overdue ? (
                          <StatusChip tone="atrasado">Atrasada</StatusChip>
                        ) : (
                          <StatusChip tone="vence-logo">
                            Sua parte: {formatBRL(mySplit?.amountDue ?? 0)}
                          </StatusChip>
                        )}
                        {expense.recurrenceActive && expense.recurringDay && (
                          <StatusChip tone="neutro">
                            <Repeat aria-hidden="true" className="size-3" />
                            Dia {expense.recurringDay}
                          </StatusChip>
                        )}
                      </div>

                      {canQuickPay && (
                        <Button
                          variant="primary"
                          size="sm"
                          loading={payingExpenseId === expense.id}
                          onClick={() => void handleQuickPay(expense)}
                        >
                          <Check aria-hidden="true" className="size-4" />
                          Paguei
                        </Button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </section>
    </section>
  );
}
