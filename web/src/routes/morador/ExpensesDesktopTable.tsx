import {
  createColumnHelper,
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type SortingState,
} from '@tanstack/react-table';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Check,
  Receipt,
  Repeat,
  Search,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  daysUntilDue,
  formatBRL,
  formatLocalDate,
  type Expense,
} from '../../api/expenses';
import {
  Avatar,
  Button,
  EmptyState,
  Segmented,
  StatusChip,
  type StatusTone,
} from '../../components';
import { buildPath } from '../paths';

export type ExpenseStatusFilter = 'ALL' | 'OPEN' | 'AWAITING' | 'PAID';

export interface ExpensesDesktopTableProps {
  expenses: Expense[];
  currentUserId: string;
  onQuickPay: (expense: Expense) => void;
  payingExpenseId: string | null;
}

interface ExpenseStatusMeta {
  filterKey: Exclude<ExpenseStatusFilter, 'ALL'>;
  label: string;
  tone: StatusTone;
}

function getExpenseStatus(
  expense: Expense,
  currentUserId: string,
): ExpenseStatusMeta {
  const mySplit = expense.splits.find((s) => s.userId === currentUserId);
  const allConfirmed =
    expense.splits.length > 0 &&
    expense.splits.every(
      (s) => s.amountDue === 0 || (s.isPaid && Boolean(s.receivedConfirmedAt)),
    );
  const anyAwaiting = expense.splits.some(
    (s) => s.amountDue > 0 && s.isPaid && !s.receivedConfirmedAt,
  );

  if (allConfirmed) {
    return { filterKey: 'PAID', label: 'Quitada', tone: 'feito' };
  }
  if (mySplit && mySplit.amountDue > 0 && !mySplit.isPaid) {
    const days = daysUntilDue(expense.dueDate);
    return days < 0
      ? { filterKey: 'OPEN', label: 'Atrasada', tone: 'atrasado' }
      : { filterKey: 'OPEN', label: 'Em aberto', tone: 'vence-logo' };
  }
  if (anyAwaiting) {
    return {
      filterKey: 'AWAITING',
      label: 'Aguardando confirmação',
      tone: 'vence-logo',
    };
  }
  return { filterKey: 'OPEN', label: 'Parcelas em aberto', tone: 'vence-logo' };
}

const columnHelper = createColumnHelper<Expense>();

export function ExpensesDesktopTable({
  expenses,
  currentUserId,
  onQuickPay,
  payingExpenseId,
}: ExpensesDesktopTableProps) {
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<ExpenseStatusFilter>('ALL');
  const [sorting, setSorting] = useState<SortingState>([
    { id: 'dueDate', desc: false },
  ]);

  const filteredData = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR');
    return expenses.filter((expense) => {
      if (statusFilter !== 'ALL') {
        const meta = getExpenseStatus(expense, currentUserId);
        if (meta.filterKey !== statusFilter) return false;
      }
      if (!query) return true;
      const inTitle = expense.title.toLocaleLowerCase('pt-BR').includes(query);
      const inPayer = (expense.paidBy?.name ?? '')
        .toLocaleLowerCase('pt-BR')
        .includes(query);
      return inTitle || inPayer;
    });
  }, [expenses, search, statusFilter, currentUserId]);

  const columns = useMemo(
    () => [
      columnHelper.accessor('title', {
        header: 'Despesa',
        cell: (info) => {
          const expense = info.row.original;
          return (
            <div className="flex flex-col gap-1">
              <Link
                to={buildPath.despesaDetalhe(expense.id)}
                className="self-start inline-flex min-h-11 items-center font-bold text-tinta hover:text-tomate-escuro hover:underline"
              >
                {expense.title}
              </Link>
              <div className="flex flex-wrap items-center gap-1.5">
                {expense.recurrenceActive && expense.recurringDay && (
                  <StatusChip tone="neutro">
                    <Repeat aria-hidden="true" className="size-3" />
                    Todo dia {expense.recurringDay}
                  </StatusChip>
                )}
                {expense.splitType === 'CUSTOM_PENDING' && (
                  <StatusChip tone="pontos">Proposta em votação</StatusChip>
                )}
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor((row) => row.paidBy?.name ?? '—', {
        id: 'paidBy',
        header: 'Quem pagou',
        enableSorting: false,
        cell: (info) => {
          const payer = info.row.original.paidBy;
          if (!payer) return <span className="text-legenda">—</span>;
          return (
            <div className="flex items-center gap-2">
              <Avatar name={payer.name} size="sm" />
              <span className="text-sm font-semibold text-tinta">
                {payer.name}
              </span>
            </div>
          );
        },
      }),
      columnHelper.accessor('dueDate', {
        header: 'Vencimento',
        cell: (info) => {
          const dueDate = info.getValue();
          return (
            <span className="text-sm font-semibold text-tinta">
              {formatLocalDate(dueDate)}
            </span>
          );
        },
      }),
      columnHelper.accessor('totalAmount', {
        header: 'Valor',
        cell: (info) => {
          const expense = info.row.original;
          const mySplit = expense.splits.find((s) => s.userId === currentUserId);
          return (
            <div className="flex flex-col">
              <span className="text-sm font-extrabold text-tinta">
                {formatBRL(info.getValue())}
              </span>
              {mySplit && (
                <span className="text-xs font-medium text-legenda">
                  Sua parte: {formatBRL(mySplit.amountDue)}
                </span>
              )}
            </div>
          );
        },
      }),
      columnHelper.display({
        id: 'status',
        header: 'Status',
        cell: (info) => {
          const meta = getExpenseStatus(info.row.original, currentUserId);
          return <StatusChip tone={meta.tone}>{meta.label}</StatusChip>;
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Ação',
        cell: (info) => {
          const expense = info.row.original;
          const mySplit = expense.splits.find((s) => s.userId === currentUserId);
          const canQuickPay =
            mySplit !== undefined &&
            !mySplit.isPaid &&
            mySplit.amountDue > 0 &&
            expense.paidBy?.id !== currentUserId;

          return (
            <div className="flex items-center justify-end gap-2">
              {canQuickPay && (
                <Button
                  variant="primary"
                  size="sm"
                  loading={payingExpenseId === expense.id}
                  aria-label={`Paguei ${expense.title}`}
                  onClick={() => onQuickPay(expense)}
                >
                  <Check aria-hidden="true" className="size-4" />
                  Paguei
                </Button>
              )}
              <Button variant="ghost" size="sm" asChild>
                <Link to={buildPath.despesaDetalhe(expense.id)}>Detalhes</Link>
              </Button>
            </div>
          );
        },
      }),
    ],
    [currentUserId, onQuickPay, payingExpenseId],
  );

  const table = useReactTable({
    data: filteredData,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const hasFilters = search.trim().length > 0 || statusFilter !== 'ALL';

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative flex-1 lg:max-w-sm">
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-legenda"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            aria-label="Buscar despesas"
            placeholder="Buscar por título ou quem pagou..."
            className="min-h-11 w-full rounded-full border border-linha bg-fundo pl-10 pr-4 text-sm font-medium text-tinta placeholder:text-legenda focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
          />
        </div>

        <div className="w-full lg:w-auto lg:min-w-[440px]">
          <Segmented
            aria-label="Filtrar despesas por status"
            value={statusFilter}
            onChange={setStatusFilter}
            options={[
              { value: 'ALL', label: 'Todas' },
              { value: 'OPEN', label: 'Em aberto' },
              { value: 'AWAITING', label: 'Aguardando' },
              { value: 'PAID', label: 'Quitadas' },
            ]}
          />
        </div>
      </div>

      {table.getRowModel().rows.length === 0 ? (
        <EmptyState
          icon={<Receipt />}
          title="Nenhuma despesa encontrada"
          description={
            hasFilters
              ? 'Tente limpar a busca ou trocar o filtro de status.'
              : 'Quando alguém lançar uma conta da casa, ela vai aparecer aqui.'
          }
          action={
            hasFilters ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setStatusFilter('ALL');
                }}
              >
                Limpar filtros
              </Button>
            ) : undefined
          }
        />
      ) : (
        <div className="overflow-x-auto rounded-[24px] border border-linha bg-fundo">
          <table className="w-full border-collapse text-left">
            <thead>
              {table.getHeaderGroups().map((headerGroup) => (
                <tr
                  key={headerGroup.id}
                  className="border-b border-linha bg-superficie"
                >
                  {headerGroup.headers.map((header) => {
                    const canSort = header.column.getCanSort();
                    const sorted = header.column.getIsSorted();
                    const ariaSort =
                      sorted === 'asc'
                        ? 'ascending'
                        : sorted === 'desc'
                          ? 'descending'
                          : 'none';
                    return (
                      <th
                        key={header.id}
                        scope="col"
                        aria-sort={canSort ? ariaSort : undefined}
                        className="px-4 py-3 text-xs font-bold uppercase tracking-wide text-legenda"
                      >
                        {header.isPlaceholder ? null : canSort ? (
                          <button
                            type="button"
                            onClick={header.column.getToggleSortingHandler()}
                            className="inline-flex min-h-11 items-center gap-1.5 text-xs font-bold uppercase tracking-wide text-legenda hover:text-tinta cursor-pointer"
                          >
                            {flexRender(
                              header.column.columnDef.header,
                              header.getContext(),
                            )}
                            {sorted === 'asc' ? (
                              <ArrowUp aria-hidden="true" className="size-3.5" />
                            ) : sorted === 'desc' ? (
                              <ArrowDown
                                aria-hidden="true"
                                className="size-3.5"
                              />
                            ) : (
                              <ArrowUpDown
                                aria-hidden="true"
                                className="size-3.5 opacity-60"
                              />
                            )}
                          </button>
                        ) : (
                          flexRender(
                            header.column.columnDef.header,
                            header.getContext(),
                          )
                        )}
                      </th>
                    );
                  })}
                </tr>
              ))}
            </thead>
            <tbody className="divide-y divide-linha">
              {table.getRowModel().rows.map((row) => (
                <tr
                  key={row.id}
                  className="transition-colors hover:bg-superficie/60"
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-4 py-3.5 align-middle">
                      {flexRender(
                        cell.column.columnDef.cell,
                        cell.getContext(),
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
