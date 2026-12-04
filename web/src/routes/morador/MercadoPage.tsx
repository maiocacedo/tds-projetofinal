import {
  ChevronDown,
  Pencil,
  Plus,
  Receipt,
  ShoppingBasket,
  Trash2,
  Undo2,
} from 'lucide-react';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  isWithinUnpurchaseWindow,
  parseUtcDateTime,
  useAssignGroceryMutation,
  useCreateGroceryMutation,
  useDeleteGroceryMutation,
  useGroceriesQuery,
  usePurchaseGroceryMutation,
  useUnassignGroceryMutation,
  useUnpurchaseGroceryMutation,
  useUpdateGroceryMutation,
  type GroceryResponse,
} from '../../api/groceries';
import { type ExpensePrefill } from '../../api/types';
import { ApiError } from '../../auth/apiClient';
import { useSession } from '../../auth/SessionContext';
import {
  Alert,
  Button,
  ChecklistItem,
  Counter,
  Dialog,
  EmptyState,
  Segmented,
  StatusChip,
  useToast,
} from '../../components';
import { paths } from '../paths';

type FilterMode = 'all' | 'mine';

interface SettlingEntry {
  origin: 'free' | 'assigned';
  plusFive: boolean;
  settled: boolean;
  inFlight: boolean;
}

/** O Counter aceita fração digitada ("2,5"); a API espera quantidade inteira 1–99. */
function toItemQuantity(value: number): number {
  return Math.min(99, Math.max(1, Math.round(value)));
}

function formatError(error: unknown): string {
  if (error instanceof ApiError) return error.message;
  if (error instanceof Error && error.message) return error.message;
  return 'Não foi possível concluir a ação agora. Tente novamente em instantes.';
}

function formatPurchasedAgo(purchasedAt: string | null, nowMs: number): string {
  const date = parseUtcDateTime(purchasedAt);
  if (!date) return 'recentemente';
  const diffMs = Math.max(0, nowMs - date.getTime());
  const minutes = Math.floor(diffMs / 60_000);
  if (minutes < 1) return 'agora';
  if (minutes < 60) return `há ${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há ${hours} h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? 'ontem' : `há ${days} dias`;
}

function buildItemsSummary(items: GroceryResponse[]): string {
  return items
    .map((item) =>
      item.quantity > 1 ? `${item.itemName} × ${item.quantity}` : item.itemName,
    )
    .join(', ');
}

export function MercadoPage() {
  const { user } = useSession();
  const navigate = useNavigate();
  const toast = useToast();

  const houseId = user?.houseId ?? '';
  const meId = user?.id ?? '';

  const groceriesQuery = useGroceriesQuery(houseId || undefined);
  const createMutation = useCreateGroceryMutation(houseId);
  const updateMutation = useUpdateGroceryMutation(houseId);
  const deleteMutation = useDeleteGroceryMutation(houseId);
  const assignMutation = useAssignGroceryMutation(houseId);
  const unassignMutation = useUnassignGroceryMutation(houseId);
  const purchaseMutation = usePurchaseGroceryMutation(houseId);
  const unpurchaseMutation = useUnpurchaseGroceryMutation(houseId);

  const [itemName, setItemName] = useState('');
  const [quantity, setQuantity] = useState(1);
  const [addError, setAddError] = useState<string | null>(null);
  const [filterMode, setFilterMode] = useState<FilterMode>('all');

  const [settlingItems, setSettlingItems] = useState<Map<string, SettlingEntry>>(
    () => new Map(),
  );

  const [confirmBuyOtherItem, setConfirmBuyOtherItem] =
    useState<GroceryResponse | null>(null);
  const [buyOtherError, setBuyOtherError] = useState<string | null>(null);

  const [editingItem, setEditingItem] = useState<GroceryResponse | null>(null);
  const [editName, setEditName] = useState('');
  const [editQuantity, setEditQuantity] = useState(1);
  const [editError, setEditError] = useState<string | null>(null);

  const [deletingItem, setDeletingItem] = useState<GroceryResponse | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);

  const [purchasedExpanded, setPurchasedExpanded] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const addInputId = useId();
  const editInputId = useId();

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  const items = groceriesQuery.data ?? [];

  const pendingItems = items.filter(
    (item) => !item.isPurchased || settlingItems.has(item.id),
  );
  const purchasedItems = items.filter(
    (item) => item.isPurchased && !settlingItems.has(item.id),
  );

  const visiblePendingItems =
    filterMode === 'mine'
      ? pendingItems.filter((item) => item.assigneeId === meId)
      : pendingItems;

  const freeItems = visiblePendingItems.filter((item) => {
    const settling = settlingItems.get(item.id);
    return settling ? settling.origin === 'free' : !item.assigneeId;
  });
  const assignedItems = visiblePendingItems.filter((item) => {
    const settling = settlingItems.get(item.id);
    return settling ? settling.origin === 'assigned' : Boolean(item.assigneeId);
  });

  const totalOpenCount = items.filter((item) => !item.isPurchased).length;

  const handleAddSubmit = async (event: FormEvent) => {
    event.preventDefault();
    const trimmed = itemName.trim();
    if (!trimmed) {
      setAddError('Escreva o nome do item que está faltando.');
      return;
    }
    setAddError(null);
    try {
      await createMutation.mutateAsync({
        itemName: trimmed,
        quantity: toItemQuantity(quantity),
      });
      setItemName('');
      setQuantity(1);
      toast.show({
        message: `${trimmed} entrou na lista.`,
        tone: 'neutro',
      });
    } catch (error) {
      setAddError(formatError(error));
    }
  };

  const handleAssign = async (item: GroceryResponse) => {
    try {
      await assignMutation.mutateAsync(item.id);
    } catch (error) {
      toast.show({ message: formatError(error), tone: 'atrasado' });
    }
  };

  const handleUnassign = async (item: GroceryResponse) => {
    try {
      await unassignMutation.mutateAsync(item.id);
    } catch (error) {
      toast.show({ message: formatError(error), tone: 'atrasado' });
    }
  };

  const clearSettlingItem = (itemId: string) => {
    setSettlingItems((prev) => {
      if (!prev.has(itemId)) return prev;
      const next = new Map(prev);
      next.delete(itemId);
      return next;
    });
  };

  const handleUnpurchase = async (itemId: string) => {
    clearSettlingItem(itemId);
    try {
      await unpurchaseMutation.mutateAsync(itemId);
      setNowMs(Date.now());
      toast.show({
        message: 'Compra desfeita. O item voltou para a lista.',
        tone: 'neutro',
      });
    } catch (error) {
      toast.show({ message: formatError(error), tone: 'atrasado' });
    }
  };

  const executePurchase = async (item: GroceryResponse) => {
    const earnsPoints = Boolean(item.createdById && item.createdById !== meId);
    const origin: 'free' | 'assigned' = item.assigneeId ? 'assigned' : 'free';
    setSettlingItems((prev) => {
      const next = new Map(prev);
      next.set(item.id, {
        origin,
        plusFive: earnsPoints,
        settled: false,
        inFlight: true,
      });
      return next;
    });

    try {
      await purchaseMutation.mutateAsync(item.id);
      setNowMs(Date.now());
      setSettlingItems((prev) => {
        const entry = prev.get(item.id);
        if (!entry) return prev;
        const next = new Map(prev);
        if (entry.settled) {
          next.delete(item.id);
        } else {
          next.set(item.id, { ...entry, inFlight: false });
        }
        return next;
      });
      toast.show({
        message: earnsPoints
          ? `Comprado! +5 pontos (${item.createdBy?.name ?? 'outro morador'} adicionou).`
          : 'Comprado! Item marcado na lista.',
        tone: 'feito',
        action: {
          label: 'Desfazer',
          onAction: () => {
            void handleUnpurchase(item.id);
          },
        },
      });
    } catch (error) {
      clearSettlingItem(item.id);
      toast.show({ message: formatError(error), tone: 'atrasado' });
      throw error;
    }
  };

  const handleChecklistChange = (item: GroceryResponse, checked: boolean) => {
    if (!checked || item.isPurchased || settlingItems.has(item.id)) return;
    if (item.assigneeId && item.assigneeId !== meId) {
      setBuyOtherError(null);
      setConfirmBuyOtherItem(item);
      return;
    }
    // O erro já virou toast em executePurchase; aqui só evitamos a rejeição
    // não tratada (o Dialog de confirmação ainda recebe o erro relançado).
    executePurchase(item).catch(() => undefined);
  };

  const handleSettled = (itemId: string) => {
    setSettlingItems((prev) => {
      const entry = prev.get(itemId);
      if (!entry) return prev;
      const next = new Map(prev);
      if (!entry.inFlight) {
        next.delete(itemId);
      } else {
        next.set(itemId, { ...entry, settled: true });
      }
      return next;
    });
  };

  const handleFilterModeChange = (nextMode: FilterMode) => {
    setFilterMode(nextMode);
    if (nextMode === filterMode) return;
    setSettlingItems((prev) => {
      if (prev.size === 0) return prev;
      const next = new Map<string, SettlingEntry>();
      for (const [id, entry] of prev) {
        if (entry.inFlight) {
          next.set(id, { ...entry, settled: true });
        }
      }
      return next;
    });
  };

  const openEditDialog = (item: GroceryResponse) => {
    setEditingItem(item);
    setEditName(item.itemName);
    setEditQuantity(item.quantity);
    setEditError(null);
  };

  const handleEditConfirm = async () => {
    if (!editingItem) return;
    const trimmed = editName.trim();
    if (!trimmed) {
      setEditError('Escreva o nome do item.');
      throw new Error('Nome obrigatório');
    }
    setEditError(null);
    try {
      await updateMutation.mutateAsync({
        itemId: editingItem.id,
        itemName: trimmed,
        quantity: toItemQuantity(editQuantity),
      });
    } catch (error) {
      setEditError(formatError(error));
      throw error;
    }
  };

  const openDeleteDialog = (item: GroceryResponse) => {
    setDeletingItem(item);
    setDeleteError(null);
  };

  const handleDeleteConfirm = async () => {
    if (!deletingItem) return;
    setDeleteError(null);
    try {
      await deleteMutation.mutateAsync(deletingItem.id);
      toast.show({
        message: `${deletingItem.itemName} saiu da lista.`,
        tone: 'neutro',
      });
    } catch (error) {
      setDeleteError(formatError(error));
      throw error;
    }
  };

  const handleLaunchExpense = () => {
    const myPurchased = purchasedItems.filter(
      (item) => item.purchasedById === meId,
    );
    const source = myPurchased.length > 0 ? myPurchased : purchasedItems;
    const prefill: ExpensePrefill = {
      title: 'Compras de mercado',
      itemsSummary: buildItemsSummary(source),
    };
    navigate(paths.novaDespesa, { state: prefill });
  };

  const renderPendingCard = (item: GroceryResponse) => {
    const settling = settlingItems.get(item.id);
    const isSettling = Boolean(settling);
    const isChecked = item.isPurchased || isSettling;
    const showPlusFive = Boolean(settling?.plusFive);

    const addedLabel =
      item.createdById === meId
        ? 'Você adicionou'
        : item.createdBy
          ? `${item.createdBy.name} adicionou`
          : 'Adicionado pela casa';

    const assigneeLabel = !item.assigneeId
      ? 'Ninguém assumiu'
      : item.assigneeId === meId
        ? 'Você vai comprar'
        : `${item.assignee?.name ?? 'Outro morador'} vai comprar`;

    const meta = (
      <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
        {item.quantity > 1 && (
          <span className="font-extrabold text-tomate-escuro">
            × {item.quantity}
          </span>
        )}
        <span>{assigneeLabel}</span>
        <span aria-hidden="true">·</span>
        <span>{addedLabel}</span>
      </span>
    );

    return (
      <article
        key={item.id}
        className="flex flex-col gap-2 rounded-[20px] border border-linha bg-fundo p-2"
      >
        <ChecklistItem
          checked={isChecked}
          onCheckedChange={(checked) => handleChecklistChange(item, checked)}
          onSettled={() => handleSettled(item.id)}
          label={item.itemName}
          meta={meta}
          className={
            isSettling ? 'bg-feito-fundo' : 'bg-superficie'
          }
          action={
            showPlusFive ? (
              <StatusChip tone="pontos">+5</StatusChip>
            ) : !isChecked && !item.assigneeId ? (
              <Button
                variant="secondary"
                size="sm"
                loading={
                  assignMutation.isPending && assignMutation.variables === item.id
                }
                onClick={() => void handleAssign(item)}
              >
                Eu compro
              </Button>
            ) : !isChecked && item.assigneeId === meId ? (
              <Button
                variant="ghost"
                size="sm"
                loading={
                  unassignMutation.isPending &&
                  unassignMutation.variables === item.id
                }
                onClick={() => void handleUnassign(item)}
              >
                Desistir
              </Button>
            ) : undefined
          }
        />

        {!isChecked && (
          <div className="flex flex-wrap items-center justify-end gap-1 px-2 pb-1">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openEditDialog(item)}
            >
              <Pencil aria-hidden="true" className="size-4" />
              Editar
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => openDeleteDialog(item)}
              className="text-atrasado-texto hover:bg-atrasado-fundo"
            >
              <Trash2 aria-hidden="true" className="size-4" />
              Apagar
            </Button>
          </div>
        )}
      </article>
    );
  };

  return (
    <section className="mx-auto flex max-w-3xl flex-col gap-6">
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-sm font-semibold text-legenda">
            {user?.houseName ?? 'Casa'} ·{' '}
            {totalOpenCount === 0
              ? 'nada faltando'
              : totalOpenCount === 1
                ? '1 item faltando'
                : `${totalOpenCount} itens faltando`}
          </p>
          <h1 className="text-3xl font-extrabold tracking-tight text-tinta">
            Mercado
          </h1>
        </div>

        {purchasedItems.length > 0 && (
          <Button variant="secondary" onClick={handleLaunchExpense}>
            <Receipt aria-hidden="true" className="size-4" />
            Lançar gasto do mercado
          </Button>
        )}
      </header>

      <form
        onSubmit={(e) => void handleAddSubmit(e)}
        noValidate
        className="flex flex-col gap-3 rounded-[24px] bg-superficie p-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
          <div className="flex min-w-0 flex-1 flex-col gap-1.5">
            <label
              htmlFor={addInputId}
              className="text-sm font-semibold text-tinta"
            >
              Adicionar item
            </label>
            <input
              id={addInputId}
              type="text"
              value={itemName}
              onChange={(e) => {
                setItemName(e.target.value);
                if (addError) setAddError(null);
              }}
              placeholder="O que está faltando? Ex.: Arroz 5 kg"
              aria-invalid={Boolean(addError) || undefined}
              className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-base font-medium text-tinta placeholder:text-legenda focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/25"
            />
          </div>

          <Counter
            label="Quantidade"
            value={quantity}
            onChange={(value) => setQuantity(toItemQuantity(value))}
            min={1}
            max={99}
          />

          <Button
            type="submit"
            loading={createMutation.isPending}
            className="sm:self-end"
          >
            <Plus aria-hidden="true" className="size-4" />
            Adicionar
          </Button>
        </div>

        {addError && (
          <p role="alert" className="text-sm font-semibold text-atrasado-texto">
            {addError}
          </p>
        )}
      </form>

      <Segmented<FilterMode>
        aria-label="Filtrar itens do mercado"
        value={filterMode}
        onChange={handleFilterModeChange}
        options={[
          { value: 'all', label: 'Todos' },
          { value: 'mine', label: 'Só os meus' },
        ]}
      />

      {groceriesQuery.isLoading ? (
        <div
          role="status"
          className="rounded-[24px] bg-superficie px-6 py-10 text-center text-texto-suave"
        >
          Carregando lista do mercado...
        </div>
      ) : groceriesQuery.isError ? (
        <Alert
          tone="atrasado"
          title="Não foi possível carregar a lista do mercado"
          description={formatError(groceriesQuery.error)}
          action={{
            label: 'Tentar novamente',
            onClick: () => void groceriesQuery.refetch(),
          }}
        />
      ) : (
        <div className="flex flex-col gap-6">
          {filterMode === 'mine' ? (
            <section aria-label="Itens assumidos por você" className="space-y-3">
              <h2 className="text-base font-extrabold text-tinta">
                Assumidos por você
              </h2>
              {visiblePendingItems.length === 0 ? (
                <EmptyState
                  icon={<ShoppingBasket />}
                  title="Nenhum item assumido por você"
                  description="Em Todos, toque em Eu compro nos itens que você vai pegar no mercado."
                />
              ) : (
                <div className="flex flex-col gap-3">
                  {visiblePendingItems.map(renderPendingCard)}
                </div>
              )}
            </section>
          ) : visiblePendingItems.length === 0 ? (
            <EmptyState
              icon={<ShoppingBasket />}
              title="Nada faltando no mercado"
              description="Adicione um item acima quando perceber algo acabando na casa."
            />
          ) : (
            <>
              {freeItems.length > 0 && (
                <section aria-label="Falta comprar" className="space-y-3">
                  <h2 className="text-base font-extrabold text-tinta">
                    Falta comprar{' '}
                    <span className="font-semibold text-legenda">
                      · ninguém assumiu
                    </span>
                  </h2>
                  <div className="flex flex-col gap-3">
                    {freeItems.map(renderPendingCard)}
                  </div>
                </section>
              )}

              {assignedItems.length > 0 && (
                <section aria-label="Alguém vai comprar" className="space-y-3">
                  <h2 className="text-base font-extrabold text-tinta">
                    Alguém vai comprar
                  </h2>
                  <div className="flex flex-col gap-3">
                    {assignedItems.map(renderPendingCard)}
                  </div>
                </section>
              )}
            </>
          )}

          {filterMode === 'all' && purchasedItems.length > 0 && (
            <section
              aria-label="Comprados nos últimos 7 dias"
              className="space-y-3 border-t border-linha pt-4"
            >
              <button
                type="button"
                aria-expanded={purchasedExpanded}
                onClick={() => setPurchasedExpanded((open) => !open)}
                className="flex min-h-11 w-full items-center justify-between gap-2 rounded-xl px-1 text-left text-base font-extrabold text-tinta hover:bg-superficie cursor-pointer"
              >
                <span>
                  Comprados nos últimos 7 dias ({purchasedItems.length})
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={[
                    'size-5 text-texto-suave motion-safe:transition-transform',
                    purchasedExpanded ? 'rotate-180' : '',
                  ].join(' ')}
                />
              </button>

              {purchasedExpanded && (
                <div className="flex flex-col gap-2.5">
                  {purchasedItems.map((item) => {
                    const canUnpurchase =
                      item.purchasedById === meId &&
                      isWithinUnpurchaseWindow(item.purchasedAt, nowMs);
                    const buyerName =
                      item.purchasedById === meId
                        ? 'Você'
                        : (item.purchasedBy?.name ?? 'Alguém');

                    return (
                      <article
                        key={item.id}
                        className="flex items-center justify-between gap-3 rounded-[18px] border border-linha bg-superficie/60 px-4 py-3"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex flex-wrap items-baseline gap-2">
                            <span className="text-[15px] font-semibold text-legenda line-through">
                              {item.itemName}
                            </span>
                            {item.quantity > 1 && (
                              <span className="text-xs font-bold text-legenda">
                                × {item.quantity}
                              </span>
                            )}
                            <StatusChip tone="feito">Comprado</StatusChip>
                          </div>
                          <p className="text-[13px] text-legenda">
                            {buyerName} comprou ·{' '}
                            {formatPurchasedAgo(item.purchasedAt, nowMs)}
                          </p>
                        </div>

                        {canUnpurchase && (
                          <Button
                            variant="secondary"
                            size="sm"
                            loading={
                              unpurchaseMutation.isPending &&
                              unpurchaseMutation.variables === item.id
                            }
                            onClick={() => void handleUnpurchase(item.id)}
                          >
                            <Undo2 aria-hidden="true" className="size-4" />
                            Desfazer
                          </Button>
                        )}
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          )}
        </div>
      )}

      <Dialog
        open={Boolean(confirmBuyOtherItem)}
        onOpenChange={(open) => {
          if (!open) {
            setConfirmBuyOtherItem(null);
            setBuyOtherError(null);
          }
        }}
        title="Comprei mesmo assim"
        description={
          confirmBuyOtherItem
            ? `${confirmBuyOtherItem.assignee?.name ?? 'Outro morador'} disse que ia comprar. Marcar como comprado por você mesmo assim?`
            : undefined
        }
        confirmLabel="Comprei mesmo assim"
        cancelLabel="Cancelar"
        loading={purchaseMutation.isPending}
        onConfirm={async () => {
          if (!confirmBuyOtherItem) return;
          setBuyOtherError(null);
          try {
            await executePurchase(confirmBuyOtherItem);
          } catch (error) {
            setBuyOtherError(formatError(error));
            throw error;
          }
        }}
      >
        {buyOtherError && <Alert tone="atrasado" title={buyOtherError} />}
      </Dialog>

      <Dialog
        open={Boolean(editingItem)}
        onOpenChange={(open) => {
          if (!open) {
            setEditingItem(null);
            setEditError(null);
          }
        }}
        title="Editar item"
        confirmLabel="Salvar"
        cancelLabel="Cancelar"
        loading={updateMutation.isPending}
        onConfirm={handleEditConfirm}
      >
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <label
              htmlFor={editInputId}
              className="text-sm font-semibold text-tinta"
            >
              Nome do item
            </label>
            <input
              id={editInputId}
              type="text"
              value={editName}
              onChange={(e) => {
                setEditName(e.target.value);
                if (editError) setEditError(null);
              }}
              className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-base font-medium text-tinta focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/25"
            />
          </div>

          <Counter
            label="Quantidade"
            value={editQuantity}
            onChange={(value) => setEditQuantity(toItemQuantity(value))}
            min={1}
            max={99}
          />

          {editError && (
            <p role="alert" className="text-sm font-semibold text-atrasado-texto">
              {editError}
            </p>
          )}
        </div>
      </Dialog>

      <Dialog
        open={Boolean(deletingItem)}
        onOpenChange={(open) => {
          if (!open) {
            setDeletingItem(null);
            setDeleteError(null);
          }
        }}
        title="Apagar item?"
        description={
          deletingItem
            ? `"${deletingItem.itemName}" vai sair da lista do mercado.`
            : undefined
        }
        confirmLabel="Apagar"
        cancelLabel="Cancelar"
        tone="danger"
        loading={deleteMutation.isPending}
        onConfirm={handleDeleteConfirm}
      >
        {deleteError && (
          <p role="alert" className="text-sm font-semibold text-atrasado-texto">
            {deleteError}
          </p>
        )}
      </Dialog>
    </section>
  );
}
