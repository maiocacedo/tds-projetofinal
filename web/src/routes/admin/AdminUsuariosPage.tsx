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
  Home,
  LoaderCircle,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  Users,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import {
  useAdminPermissionsQuery,
  useAdminUsersQuery,
  type AdminUser,
} from '../../api/admin';
import { PERMISSIONS } from '../../api/me';
import { useSession } from '../../auth/SessionContext';
import {
  Alert,
  Avatar,
  Button,
  EmptyState,
  Segmented,
  StatusChip,
  type SegmentedOption,
} from '../../components';
import { PermissionEditorPanel } from './PermissionEditorPanel';

type UserFilter = 'todos' | 'moradores' | 'sem-casa' | 'admins';

const FILTER_OPTIONS: SegmentedOption<UserFilter>[] = [
  { value: 'todos', label: 'Todos' },
  { value: 'moradores', label: 'Moradores' },
  { value: 'sem-casa', label: 'Sem casa' },
  { value: 'admins', label: 'Admins' },
];

const TOTAL_PERMISSIONS = 9;
const columnHelper = createColumnHelper<AdminUser>();

function PermissionSegments({
  count,
  isAdmin,
}: {
  count: number;
  isAdmin: boolean;
}) {
  const active = Math.max(0, Math.min(TOTAL_PERMISSIONS, count));

  return (
    <div className="flex items-center gap-2.5">
      <div
        role="img"
        aria-label={`${active} de ${TOTAL_PERMISSIONS} permissões ativas`}
        className="flex items-center gap-1"
      >
        {Array.from({ length: TOTAL_PERMISSIONS }, (_, index) => {
          const filled = index < active;
          return (
            <span
              key={index}
              aria-hidden="true"
              className={[
                'h-2.5 w-2 rounded-full transition-colors',
                filled ? (isAdmin ? 'bg-tomate' : 'bg-tinta') : 'bg-linha',
              ].join(' ')}
            />
          );
        })}
      </div>
      <span className="text-xs font-bold tabular-nums text-texto-suave">
        {active} de {TOTAL_PERMISSIONS}
      </span>
    </div>
  );
}

function SortIcon({ direction }: { direction: false | 'asc' | 'desc' }) {
  if (direction === 'asc') {
    return <ArrowUp aria-hidden="true" className="size-3.5 text-tomate-escuro" />;
  }
  if (direction === 'desc') {
    return <ArrowDown aria-hidden="true" className="size-3.5 text-tomate-escuro" />;
  }
  return <ArrowUpDown aria-hidden="true" className="size-3.5 text-legenda" />;
}

export function AdminUsuariosPage() {
  const { user: currentUser } = useSession();
  const usersQuery = useAdminUsersQuery();
  const permissionsQuery = useAdminPermissionsQuery();

  const [search, setSearch] = useState('');
  const [segment, setSegment] = useState<UserFilter>('todos');
  const [sorting, setSorting] = useState<SortingState>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const users = useMemo(() => usersQuery.data ?? [], [usersQuery.data]);
  const permissionsCatalog = permissionsQuery.data ?? [];

  const filteredUsers = useMemo(() => {
    const query = search.trim().toLocaleLowerCase('pt-BR');
    return users.filter((item) => {
      if (segment === 'moradores' && !item.houseId) return false;
      if (segment === 'sem-casa' && item.houseId !== null) return false;
      if (segment === 'admins' && !item.permissions.includes(PERMISSIONS.ADMIN_USERS)) {
        return false;
      }
      if (!query) return true;
      const haystack = [item.name, item.email, item.houseName ?? '']
        .join(' ')
        .toLocaleLowerCase('pt-BR');
      return haystack.includes(query);
    });
  }, [users, segment, search]);

  const selectedUser = useMemo(
    () => users.find((item) => item.id === selectedUserId) ?? null,
    [users, selectedUserId],
  );

  const columns = useMemo(
    () => [
      columnHelper.accessor('name', {
        id: 'name',
        header: 'Pessoa',
        sortDescFirst: false,
        cell: (info) => {
          const item = info.row.original;
          const isSelf = item.id === currentUser?.id;
          return (
            <div className="flex items-center gap-3">
              <Avatar name={item.name} size="sm" />
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="truncate font-bold text-tinta">{item.name}</span>
                  {isSelf && <StatusChip tone="pontos">Você</StatusChip>}
                </div>
                <p className="truncate text-xs text-legenda">{item.email}</p>
              </div>
            </div>
          );
        },
      }),
      columnHelper.accessor((row) => row.houseName ?? '', {
        id: 'house',
        header: 'Casa',
        sortDescFirst: false,
        cell: (info) => {
          const item = info.row.original;
          if (!item.houseName) {
            return <StatusChip tone="neutro">Sem casa</StatusChip>;
          }
          return (
            <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-tinta">
              <Home aria-hidden="true" className="size-4 shrink-0 text-legenda" />
              {item.houseName}
            </span>
          );
        },
      }),
      columnHelper.accessor((row) => row.permissions.length, {
        id: 'permissions',
        header: 'Permissões',
        sortDescFirst: false,
        cell: (info) => {
          const item = info.row.original;
          const isAdmin = item.permissions.includes(PERMISSIONS.ADMIN_USERS);
          return (
            <div className="flex flex-wrap items-center gap-2">
              <PermissionSegments count={item.permissions.length} isAdmin={isAdmin} />
              {isAdmin && (
                <StatusChip tone="feito">
                  <ShieldCheck aria-hidden="true" className="size-3.5" />
                  Admin
                </StatusChip>
              )}
            </div>
          );
        },
      }),
      columnHelper.display({
        id: 'actions',
        header: 'Ações',
        enableSorting: false,
        cell: (info) => {
          const item = info.row.original;
          return (
            <div className="flex justify-end">
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Editar permissões de ${item.name}`}
                onClick={() => setSelectedUserId(item.id)}
              >
                <SlidersHorizontal aria-hidden="true" className="size-4" />
                Permissões
              </Button>
            </div>
          );
        },
      }),
    ],
    [currentUser?.id],
  );

  const table = useReactTable({
    data: filteredUsers,
    columns,
    state: { sorting },
    onSortingChange: setSorting,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const sortedRows = table.getRowModel().rows;
  const hasFilters = search.trim().length > 0 || segment !== 'todos';

  const clearFilters = () => {
    setSearch('');
    setSegment('todos');
  };

  return (
    <section className="space-y-6">
      <header className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div className="space-y-1">
          <h1 className="text-2xl font-extrabold tracking-tight text-tinta sm:text-3xl">
            Administração de usuários
          </h1>
          <p className="text-[15px] text-texto-suave">
            Busque pessoas, acompanhe as 9 permissões e ajuste acessos com segurança.
          </p>
        </div>
        {!usersQuery.isLoading && !usersQuery.isError && (
          <p className="text-xs font-semibold text-legenda">
            Mostrando {sortedRows.length} de {users.length} pessoas
          </p>
        )}
      </header>

      <div className="flex flex-col gap-3 rounded-[24px] border border-linha bg-superficie/45 p-4 md:flex-row md:items-center md:justify-between">
        <label className="relative flex-1 md:max-w-sm">
          <span className="sr-only">Buscar por nome, e-mail ou casa</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute left-3.5 top-1/2 size-4 -translate-y-1/2 text-legenda"
          />
          <input
            type="search"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Buscar por nome, e-mail ou casa"
            aria-label="Buscar por nome, e-mail ou casa"
            className="min-h-11 w-full rounded-full border border-linha bg-fundo pl-10 pr-4 text-sm text-tinta placeholder:text-legenda focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
          />
        </label>

        <Segmented
          aria-label="Filtrar usuários"
          value={segment}
          onChange={setSegment}
          options={FILTER_OPTIONS}
          className="md:w-auto md:min-w-[380px]"
        />
      </div>

      {usersQuery.isLoading ? (
        <div
          role="status"
          aria-live="polite"
          className="flex min-h-[220px] items-center justify-center gap-2 rounded-[24px] border border-linha bg-superficie/35 text-texto-suave"
        >
          <LoaderCircle aria-hidden="true" className="size-5 animate-spin" />
          <span>Carregando usuários…</span>
        </div>
      ) : usersQuery.isError ? (
        <Alert
          tone="atrasado"
          title="Não foi possível carregar os usuários"
          description="Confira sua conexão e tente novamente."
          action={{
            label: 'Tentar de novo',
            onClick: () => void usersQuery.refetch(),
          }}
        />
      ) : sortedRows.length === 0 ? (
        <EmptyState
          icon={<Users />}
          title="Nenhuma pessoa encontrada"
          description={
            hasFilters
              ? 'Nenhuma conta corresponde à busca ou ao filtro selecionado.'
              : 'Ainda não há usuários cadastrados.'
          }
          action={
            hasFilters ? (
              <Button variant="secondary" onClick={clearFilters}>
                Limpar filtros
              </Button>
            ) : undefined
          }
        />
      ) : (
        <>
          {/* Visualização desktop: TanStack Table */}
          <div className="hidden overflow-hidden rounded-[24px] border border-linha bg-fundo md:block">
            <table aria-label="Lista de usuários" className="w-full border-collapse text-left">
              <thead className="border-b border-linha bg-superficie/70">
                {table.getHeaderGroups().map((headerGroup) => (
                  <tr key={headerGroup.id}>
                    {headerGroup.headers.map((header) => {
                      const canSort = header.column.getCanSort();
                      const sorted = header.column.getIsSorted();
                      const ariaSort = canSort
                        ? sorted === 'asc'
                          ? 'ascending'
                          : sorted === 'desc'
                            ? 'descending'
                            : 'none'
                        : undefined;
                      const isActions = header.column.id === 'actions';

                      return (
                        <th
                          key={header.id}
                          scope="col"
                          aria-sort={ariaSort}
                          className={[
                            'px-4 py-3 text-xs font-extrabold uppercase tracking-wide text-legenda',
                            isActions ? 'text-right' : '',
                          ]
                            .filter(Boolean)
                            .join(' ')}
                        >
                          {header.isPlaceholder ? null : canSort ? (
                            <button
                              type="button"
                              onClick={header.column.getToggleSortingHandler()}
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-lg px-1.5 py-1 text-left font-extrabold uppercase tracking-wide text-tinta hover:bg-fundo cursor-pointer"
                            >
                              {flexRender(
                                header.column.columnDef.header,
                                header.getContext(),
                              )}
                              <SortIcon direction={sorted} />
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
                {sortedRows.map((row) => (
                  <tr
                    key={row.id}
                    className="transition-colors hover:bg-superficie/45"
                  >
                    {row.getVisibleCells().map((cell) => (
                      <td key={cell.id} className="px-4 py-3.5 align-middle">
                        {flexRender(cell.column.columnDef.cell, cell.getContext())}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Visualização celular: cards limpos */}
          <div
            data-testid="admin-users-cards"
            className="space-y-3 md:hidden"
          >
            {sortedRows.map((row) => {
              const item = row.original;
              const isSelf = item.id === currentUser?.id;
              const isAdmin = item.permissions.includes(PERMISSIONS.ADMIN_USERS);
              return (
                <article
                  key={item.id}
                  className="space-y-3 rounded-[24px] border border-linha bg-superficie/40 p-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <Avatar name={item.name} size="md" />
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h2 className="truncate text-base font-extrabold text-tinta">
                            {item.name}
                          </h2>
                          {isSelf && <StatusChip tone="pontos">Você</StatusChip>}
                        </div>
                        <p className="truncate text-xs text-legenda">{item.email}</p>
                      </div>
                    </div>
                    {isAdmin && (
                      <StatusChip tone="feito">
                        <ShieldCheck aria-hidden="true" className="size-3.5" />
                        Admin
                      </StatusChip>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-linha/70 pt-3">
                    {item.houseName ? (
                      <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-tinta">
                        <Home aria-hidden="true" className="size-4 text-legenda" />
                        {item.houseName}
                      </span>
                    ) : (
                      <StatusChip tone="neutro">Sem casa</StatusChip>
                    )}

                    <PermissionSegments
                      count={item.permissions.length}
                      isAdmin={isAdmin}
                    />
                  </div>

                  <Button
                    variant="secondary"
                    size="sm"
                    className="w-full"
                    aria-label={`Editar permissões de ${item.name}`}
                    onClick={() => setSelectedUserId(item.id)}
                  >
                    <SlidersHorizontal aria-hidden="true" className="size-4" />
                    Editar permissões
                  </Button>
                </article>
              );
            })}
          </div>
        </>
      )}

      <PermissionEditorPanel
        user={selectedUser}
        open={Boolean(selectedUser)}
        onOpenChange={(open) => {
          if (!open) setSelectedUserId(null);
        }}
        permissionsCatalog={permissionsCatalog}
        currentUserId={currentUser?.id ?? null}
      />
    </section>
  );
}
