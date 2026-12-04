import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Route, Routes, useLocation } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translateApiError } from '../../../api/errors';
import { isWithinUnpurchaseWindow, unpurchaseGrocery } from '../../../api/groceries';
import { ApiError } from '../../../auth/apiClient';
import type { ExpensePrefill } from '../../../api/types';
import {
  HOUSE_JABUTICABA_ID,
  MOCK_MORADOR_ID,
  seedSession,
} from '../../../mocks/db';
import {
  resetGroceriesMocks,
  type MockGroceryRecord,
} from '../../../mocks/handlers/groceries';
import { server } from '../../../mocks/server';
import { setPrefersReducedMotion } from '../../../test/motion';
import { renderWithProviders } from '../../../test/renderWithProviders';
import { MercadoPage } from '../MercadoPage';

function toUtcWithoutOffset(date: Date): string {
  return date.toISOString().replace('Z', '');
}

function getItemCard(itemName: string | RegExp): HTMLElement {
  const label = screen.getByText(itemName);
  const article = label.closest('article');
  if (!article) {
    throw new Error(`Card <article> not found for ${String(itemName)}`);
  }
  return article;
}

describe('MercadoPage (/mercado)', { timeout: 20_000 }, () => {
  beforeEach(() => {
    resetGroceriesMocks();
    seedSession({}, MOCK_MORADOR_ID);
  });

  it('adds a new item using quick-add and typable Counter, validating empty input', async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(undefined, { route: '/mercado' });

    await screen.findByRole(
      'heading',
      { level: 1, name: 'Mercado' },
      { timeout: 4000 },
    );

    await user.click(screen.getByRole('button', { name: 'Adicionar' }));
    expect(screen.getByRole('alert')).toHaveTextContent(
      /escreva o nome do item/i,
    );

    const nameInput = screen.getByLabelText('Adicionar item');
    const qtyInput = screen.getByRole('spinbutton', { name: 'Quantidade' });

    await user.type(nameInput, 'Sabão em pó');
    await user.clear(qtyInput);
    await user.type(qtyInput, '4');
    await user.click(screen.getByRole('button', { name: 'Adicionar' }));

    const card = await waitFor(() => getItemCard('Sabão em pó'));
    expect(within(card).getByText('× 4')).toBeInTheDocument();
    expect(within(card).getByText(/você adicionou/i)).toBeInTheDocument();
    expect(within(card).getByText(/ninguém assumiu/i)).toBeInTheDocument();
    expect(nameInput).toHaveValue('');
    expect(qtyInput).toHaveValue('1');
  });

  it('filters between Todos and Só os meus and hides items purchased over 7 days ago', async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(undefined, { route: '/mercado' });

    await screen.findByText('Detergente', {}, { timeout: 4000 });
    expect(screen.getByText('Ovos (dúzia)')).toBeInTheDocument();
    expect(screen.getByText('Café 500 g')).toBeInTheDocument();
    expect(screen.getByText('Arroz 5 kg')).toBeInTheDocument();
    expect(screen.queryByText('Item antigo (>7 dias)')).toBeNull();

    await user.click(screen.getByRole('radio', { name: 'Só os meus' }));

    expect(screen.getByText('Ovos (dúzia)')).toBeInTheDocument();
    expect(screen.queryByText('Detergente')).toBeNull();
    expect(screen.queryByText('Café 500 g')).toBeNull();
    expect(screen.queryByText('Arroz 5 kg')).toBeNull();

    await user.click(screen.getByRole('button', { name: 'Desistir' }));
    expect(
      await screen.findByText('Nenhum item assumido por você'),
    ).toBeInTheDocument();
  });

  it('claims a free item with Eu compro and releases it with Desistir', async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(undefined, { route: '/mercado' });

    await screen.findByText('Detergente', {}, { timeout: 4000 });
    const card = getItemCard('Detergente');

    await user.click(within(card).getByRole('button', { name: 'Eu compro' }));
    await waitFor(() =>
      expect(within(getItemCard('Detergente')).getByText(/você vai comprar/i)).toBeInTheDocument(),
    );

    await user.click(
      within(getItemCard('Detergente')).getByRole('button', { name: 'Desistir' }),
    );
    await waitFor(() =>
      expect(within(getItemCard('Detergente')).getByText(/ninguém assumiu/i)).toBeInTheDocument(),
    );
  });

  it('asks confirmation "Comprei mesmo assim" when another resident assigned the item', async () => {
    const user = userEvent.setup({ delay: null });
    let purchaseCalls = 0;
    server.use(
      http.put(
        '/api/houses/:houseId/groceries/:itemId/purchase',
        async ({ params }) => {
          purchaseCalls += 1;
          // Continua com fluxo real via reset não necessário: simulamos resposta direta
          return HttpResponse.json({
            id: String(params.itemId),
            houseId: String(params.houseId),
            itemName: 'Café 500 g',
            quantity: 2,
            assigneeId: MOCK_MORADOR_ID,
            isPurchased: true,
            createdById: 'user-carla',
            purchasedById: MOCK_MORADOR_ID,
            createdBy: { id: 'user-carla', name: 'Carla Mendes' },
            assignee: { id: MOCK_MORADOR_ID, name: 'Bruno Lima' },
            purchasedBy: { id: MOCK_MORADOR_ID, name: 'Bruno Lima' },
            purchasedAt: toUtcWithoutOffset(new Date()),
          });
        },
      ),
    );

    renderWithProviders(undefined, { route: '/mercado' });
    await screen.findByText('Café 500 g', {}, { timeout: 4000 });

    const cafeCard = getItemCard('Café 500 g');
    const checkbox = within(cafeCard).getByRole('checkbox');
    await user.click(checkbox);

    const dialog = await screen.findByRole('dialog', {
      name: 'Comprei mesmo assim',
    });
    expect(dialog).toHaveAccessibleDescription(
      /Carla Mendes disse que ia comprar/i,
    );
    expect(purchaseCalls).toBe(0);

    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(purchaseCalls).toBe(0);

    await user.click(within(getItemCard('Café 500 g')).getByRole('checkbox'));
    const reopenDialog = await screen.findByRole('dialog', {
      name: 'Comprei mesmo assim',
    });
    await user.click(
      within(reopenDialog).getByRole('button', { name: 'Comprei mesmo assim' }),
    );

    await waitFor(() => expect(purchaseCalls).toBe(1));
    expect(await screen.findByRole('status')).toHaveTextContent(/\+5 pontos/i);
  });

  it('completes in place showing +5 only when another resident added the item, and undoes via toast', async () => {
    const user = userEvent.setup({ delay: null });
    const unpurchaseSpy = vi.fn();
    let releasePurchase!: () => void;
    const purchaseGate = new Promise<void>((resolve) => {
      releasePurchase = resolve;
    });
    let gatedFirstPurchase = false;
    server.use(
      http.put(
        '/api/houses/:houseId/groceries/:itemId/purchase',
        async ({ params }) => {
          if (!gatedFirstPurchase && String(params.itemId) === 'groc-detergente') {
            gatedFirstPurchase = true;
            await purchaseGate;
          }
          return undefined;
        },
      ),
    );
    const handleRequestStart = ({ request }: { request: Request }) => {
      if (request.url.endsWith('/unpurchase')) {
        unpurchaseSpy();
      }
    };
    server.events.on('request:start', handleRequestStart);

    try {
      renderWithProviders(undefined, { route: '/mercado' });
      await screen.findByText('Detergente', {}, { timeout: 4000 });

      // 1) Item adicionado por OUTRO morador (Carla) -> trava PUT /purchase para validar +5 em Falta comprar deterministicamente
      const detergenteCard = getItemCard('Detergente');
      await user.click(within(detergenteCard).getByRole('checkbox'));

      const pendingSection = screen.getByRole('region', { name: 'Falta comprar' });
      expect(within(pendingSection).getByText('Detergente')).toBeInTheDocument();
      expect(
        await within(getItemCard('Detergente')).findByText('+5', {}, { timeout: 4000 }),
      ).toBeInTheDocument();

      releasePurchase();

      const toastWithPoints = await screen.findByRole('status', {}, { timeout: 4000 });
      expect(toastWithPoints).toHaveTextContent(/\+5 pontos/i);

      await waitFor(
        () => {
          const doneSection = screen.getByRole('region', {
            name: 'Comprados nos últimos 7 dias',
          });
          expect(within(doneSection).getByText('Detergente')).toBeInTheDocument();
        },
        { timeout: 4000 },
      );

      // Fechar o toast anterior para validar o segundo toast com clareza
      await user.click(
        within(toastWithPoints).getByRole('button', { name: 'Fechar aviso' }),
      );

      // 2) Item adicionado por MIM (Bruno) -> NÃO exibe +5; clicar em Desfazer chama /unpurchase
      const papelCard = getItemCard('Papel higiênico 12 rolos');
      await user.click(within(papelCard).getByRole('checkbox'));

      const toastWithoutPoints = await screen.findByRole('status', {}, { timeout: 4000 });
      expect(toastWithoutPoints).not.toHaveTextContent(/\+5/);
      expect(within(getItemCard('Papel higiênico 12 rolos')).queryByText('+5')).toBeNull();

      await user.click(
        within(toastWithoutPoints).getByRole('button', { name: 'Desfazer' }),
      );
      await waitFor(() => expect(unpurchaseSpy).toHaveBeenCalledTimes(1));

      await waitFor(() => {
        const freeRegion = screen.getByRole('region', { name: 'Falta comprar' });
        expect(
          within(freeRegion).getByRole('checkbox', {
            name: /Papel higiênico 12 rolos/i,
          }),
        ).not.toBeChecked();
      });
    } finally {
      releasePurchase();
      server.events.removeListener('request:start', handleRequestStart);
    }
  });

  it('settles immediately with prefers-reduced-motion', async () => {
    setPrefersReducedMotion(true);
    const user = userEvent.setup({ delay: null });
    renderWithProviders(undefined, { route: '/mercado' });

    await screen.findByText('Detergente', {}, { timeout: 4000 });
    await user.click(within(getItemCard('Detergente')).getByRole('checkbox'));

    await waitFor(() => {
      const doneSection = screen.getByRole('region', {
        name: 'Comprados nos últimos 7 dias',
      });
      expect(within(doneSection).getByText('Detergente')).toBeInTheDocument();
    });
  });

  it('parses UTC LocalDateTime without offset and shows Desfazer only within 10 minutes for the buyer', async () => {
    const threeMinutesAgo = toUtcWithoutOffset(
      new Date(Date.now() - 3 * 60 * 1000),
    );
    const fifteenMinutesAgo = toUtcWithoutOffset(
      new Date(Date.now() - 15 * 60 * 1000),
    );

    expect(isWithinUnpurchaseWindow(threeMinutesAgo)).toBe(true);
    expect(isWithinUnpurchaseWindow(fifteenMinutesAgo)).toBe(false);

    const customSeed: MockGroceryRecord[] = [
      {
        id: 'groc-recent',
        houseId: HOUSE_JABUTICABA_ID,
        itemName: 'Pão de forma',
        quantity: 1,
        assigneeId: MOCK_MORADOR_ID,
        previousAssigneeId: null,
        isPurchased: true,
        createdById: 'user-carla',
        purchasedById: MOCK_MORADOR_ID,
        purchasedAt: threeMinutesAgo,
      },
      {
        id: 'groc-expired',
        houseId: HOUSE_JABUTICABA_ID,
        itemName: 'Manteiga',
        quantity: 1,
        assigneeId: MOCK_MORADOR_ID,
        previousAssigneeId: null,
        isPurchased: true,
        createdById: 'user-carla',
        purchasedById: MOCK_MORADOR_ID,
        purchasedAt: fifteenMinutesAgo,
      },
    ];
    resetGroceriesMocks(customSeed);

    const user = userEvent.setup({ delay: null });
    renderWithProviders(undefined, { route: '/mercado' });

    await screen.findByText('Pão de forma', {}, { timeout: 4000 });
    const recentCard = getItemCard('Pão de forma');
    const expiredCard = getItemCard('Manteiga');

    expect(
      within(recentCard).getByRole('button', { name: 'Desfazer' }),
    ).toBeInTheDocument();
    expect(
      within(expiredCard).queryByRole('button', { name: 'Desfazer' }),
    ).toBeNull();

    await user.click(within(recentCard).getByRole('button', { name: 'Desfazer' }));
    await waitFor(() => {
      const freeRegion = screen.getByRole('region', { name: 'Falta comprar' });
      expect(within(freeRegion).getByText('Pão de forma')).toBeInTheDocument();
    });
  });

  it('edits and deletes a non-purchased item', async () => {
    const user = userEvent.setup({ delay: null });
    renderWithProviders(undefined, { route: '/mercado' });

    await screen.findByText('Papel higiênico 12 rolos', {}, { timeout: 4000 });
    await user.click(
      within(getItemCard('Papel higiênico 12 rolos')).getByRole('button', {
        name: 'Editar',
      }),
    );

    const editDialog = await screen.findByRole('dialog', { name: 'Editar item' });
    const editName = within(editDialog).getByLabelText('Nome do item');
    const editQty = within(editDialog).getByRole('spinbutton', {
      name: 'Quantidade',
    });

    await user.clear(editName);
    await user.type(editName, 'Papel higiênico 16 rolos');
    await user.clear(editQty);
    await user.type(editQty, '2');
    await user.click(within(editDialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() =>
      expect(screen.queryByRole('dialog')).toBeNull(),
    );
    const updatedCard = await waitFor(() =>
      getItemCard('Papel higiênico 16 rolos'),
    );
    expect(within(updatedCard).getByText('× 2')).toBeInTheDocument();

    await user.click(
      within(updatedCard).getByRole('button', { name: 'Apagar' }),
    );
    const deleteDialog = await screen.findByRole('dialog', {
      name: 'Apagar item?',
    });
    await user.click(
      within(deleteDialog).getByRole('button', { name: 'Apagar' }),
    );

    await waitFor(() =>
      expect(screen.queryByText('Papel higiênico 16 rolos')).toBeNull(),
    );
  });

  it('navigates to /contas/nova with ExpensePrefill when clicking Lançar gasto do mercado', async () => {
    const user = userEvent.setup({ delay: null });

    function NovaDespesaProbe() {
      const location = useLocation();
      const state = location.state as ExpensePrefill | null;
      return (
        <div>
          <h1>Nova despesa destino</h1>
          <p data-testid="prefill-title">{state?.title ?? ''}</p>
          <p data-testid="prefill-summary">{state?.itemsSummary ?? ''}</p>
        </div>
      );
    }

    renderWithProviders(
      <Routes>
        <Route path="/mercado" element={<MercadoPage />} />
        <Route path="/contas/nova" element={<NovaDespesaProbe />} />
      </Routes>,
      { route: '/mercado' },
    );

    const launchBtn = await screen.findByRole(
      'button',
      { name: 'Lançar gasto do mercado' },
      { timeout: 4000 },
    );
    await user.click(launchBtn);

    await screen.findByRole('heading', { name: 'Nova despesa destino' });
    expect(screen.getByTestId('prefill-title')).toHaveTextContent(
      'Compras de mercado',
    );
    expect(screen.getByTestId('prefill-summary')).toHaveTextContent(
      'Arroz 5 kg',
    );
  });

  it('translates the 6 exclusive grocery API errors to pt-BR', () => {
    const keys = [
      'item already purchased',
      'item already assigned',
      'only the assignee can unassign',
      'item is not purchased',
      'only the buyer can unpurchase',
      'unpurchase window expired',
    ];
    for (const key of keys) {
      const translated = translateApiError(key);
      expect(translated).not.toBe(
        'Não foi possível concluir a ação agora. Tente novamente em instantes.',
      );
    }
  });
  it('purchase via checkbox with 409 shows the toast without an unhandled rejection', async () => {
    const user = userEvent.setup({ delay: null });
    const unhandled = vi.fn();
    process.on('unhandledRejection', unhandled);
    server.use(
      http.put('/api/houses/:houseId/groceries/:itemId/purchase', () =>
        HttpResponse.json({ error: 'item already purchased' }, { status: 409 }),
      ),
    );

    try {
      renderWithProviders(undefined, { route: '/mercado' });
      await screen.findByText('Detergente', {}, { timeout: 4000 });

      await user.click(within(getItemCard('Detergente')).getByRole('checkbox'));

      expect(
        await screen.findByText(
          translateApiError('item already purchased'),
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
      // Dá tempo para o Node emitir 'unhandledRejection' (macrotask seguinte)
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(unhandled).not.toHaveBeenCalled();
    } finally {
      process.off('unhandledRejection', unhandled);
    }
  });

  it('rounds a typed fractional quantity ("2,5") to an integer before sending', async () => {
    const user = userEvent.setup({ delay: null });
    const bodies: Array<Record<string, unknown>> = [];
    server.use(
      http.post('/api/houses/:houseId/groceries', async ({ request }) => {
        bodies.push((await request.clone().json()) as Record<string, unknown>);
      }),
      http.put('/api/houses/:houseId/groceries/:itemId', async ({ request }) => {
        bodies.push((await request.clone().json()) as Record<string, unknown>);
      }),
    );

    renderWithProviders(undefined, { route: '/mercado' });
    await screen.findByRole(
      'heading',
      { level: 1, name: 'Mercado' },
      { timeout: 4000 },
    );

    await user.type(screen.getByLabelText('Adicionar item'), 'Leite');
    const qtyInput = screen.getByRole('spinbutton', { name: 'Quantidade' });
    await user.clear(qtyInput);
    await user.type(qtyInput, '2,5');
    await user.click(screen.getByRole('button', { name: 'Adicionar' }));

    await waitFor(() => expect(bodies).toHaveLength(1));
    expect(Number.isInteger(bodies[0].quantity)).toBe(true);
    expect(bodies[0].quantity).toBe(3);

    // Edição: mesma regra
    await user.click(
      within(getItemCard('Papel higiênico 12 rolos')).getByRole('button', {
        name: 'Editar',
      }),
    );
    const editDialog = await screen.findByRole('dialog', { name: 'Editar item' });
    const editQty = within(editDialog).getByRole('spinbutton', {
      name: 'Quantidade',
    });
    await user.clear(editQty);
    await user.type(editQty, '4,2');
    await user.click(within(editDialog).getByRole('button', { name: 'Salvar' }));

    await waitFor(() => expect(bodies).toHaveLength(2));
    expect(Number.isInteger(bodies[1].quantity)).toBe(true);
    expect(bodies[1].quantity).toBe(4);
  });

  it('mock returns 409 (ConflictException) when unpurchasing an item that is not purchased', async () => {
    const error: unknown = await unpurchaseGrocery(
      HOUSE_JABUTICABA_ID,
      'groc-detergente',
    ).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(409);
    expect((error as ApiError).code).toBe('item is not purchased');
  });

  // -------------------------------------------------------------------------
  // Correção Nível 3 — Rodada 2
  // -------------------------------------------------------------------------

  it('handles items whose ids collide with Object.prototype keys ("constructor" and "__proto__")', async () => {
    setPrefersReducedMotion(true);
    const customSeed: MockGroceryRecord[] = [
      {
        id: 'constructor',
        houseId: HOUSE_JABUTICABA_ID,
        itemName: 'Açúcar cristal',
        quantity: 1,
        assigneeId: null,
        previousAssigneeId: null,
        isPurchased: false,
        createdById: 'user-carla',
        purchasedById: null,
        purchasedAt: null,
      },
      {
        id: '__proto__',
        houseId: HOUSE_JABUTICABA_ID,
        itemName: 'Sal refinado',
        quantity: 1,
        assigneeId: null,
        previousAssigneeId: null,
        isPurchased: false,
        createdById: MOCK_MORADOR_ID,
        purchasedById: null,
        purchasedAt: null,
      },
    ];
    resetGroceriesMocks(customSeed);

    const user = userEvent.setup({ delay: null });
    renderWithProviders(undefined, { route: '/mercado' });

    await screen.findByText('Açúcar cristal', {}, { timeout: 4000 });
    const constructorCheckbox = within(getItemCard('Açúcar cristal')).getByRole(
      'checkbox',
    );
    const protoCheckbox = within(getItemCard('Sal refinado')).getByRole('checkbox');

    expect(constructorCheckbox).not.toBeChecked();
    expect(protoCheckbox).not.toBeChecked();

    await user.click(constructorCheckbox);
    await waitFor(() => {
      const doneSection = screen.getByRole('region', {
        name: 'Comprados nos últimos 7 dias',
      });
      expect(within(doneSection).getByText('Açúcar cristal')).toBeInTheDocument();
    });

    await user.click(within(getItemCard('Sal refinado')).getByRole('checkbox'));
    await waitFor(() => {
      const doneSection = screen.getByRole('region', {
        name: 'Comprados nos últimos 7 dias',
      });
      expect(within(doneSection).getByText('Sal refinado')).toBeInTheDocument();
    });
  });

  it('does not leave items stuck in settlingItems when switching Todos/Só os meus during the 950ms settle window or while in flight', async () => {
    setPrefersReducedMotion(false);
    const user = userEvent.setup({ delay: null });

    // Caso 1: mutation já resolveu (inFlight=false), mas usuário troca filtro dentro dos 950ms
    const firstRender = renderWithProviders(undefined, { route: '/mercado' });
    await screen.findByText('Detergente', {}, { timeout: 4000 });

    await user.click(within(getItemCard('Detergente')).getByRole('checkbox'));
    await screen.findByRole('status', {}, { timeout: 4000 });

    await user.click(screen.getByRole('radio', { name: 'Só os meus' }));
    await user.click(screen.getByRole('radio', { name: 'Todos' }));

    const doneSection = await screen.findByRole(
      'region',
      { name: 'Comprados nos últimos 7 dias' },
      { timeout: 4000 },
    );
    expect(within(doneSection).getByText('Detergente')).toBeInTheDocument();
    const pendingSection = screen.getByRole('region', { name: 'Falta comprar' });
    expect(within(pendingSection).queryByText('Detergente')).toBeNull();

    firstRender.unmount();

    // Caso 2: mutation ainda em voo (inFlight=true) quando usuário troca filtro
    resetGroceriesMocks();
    let releasePurchase!: () => void;
    const purchaseGate = new Promise<void>((resolve) => {
      releasePurchase = resolve;
    });
    let getCount = 0;
    server.use(
      http.put(
        '/api/houses/:houseId/groceries/:itemId/purchase',
        async ({ params }) => {
          await purchaseGate;
          return HttpResponse.json({
            id: String(params.itemId),
            houseId: String(params.houseId),
            itemName: 'Detergente',
            quantity: 3,
            assigneeId: MOCK_MORADOR_ID,
            isPurchased: true,
            createdById: 'user-carla',
            purchasedById: MOCK_MORADOR_ID,
            createdBy: { id: 'user-carla', name: 'Carla Mendes' },
            assignee: { id: MOCK_MORADOR_ID, name: 'Bruno Lima' },
            purchasedBy: { id: MOCK_MORADOR_ID, name: 'Bruno Lima' },
            purchasedAt: toUtcWithoutOffset(new Date()),
          });
        },
      ),
      http.get('/api/houses/:houseId/groceries', () => {
        getCount += 1;
        const purchased = getCount > 1;
        return HttpResponse.json([
          {
            id: 'groc-detergente',
            houseId: HOUSE_JABUTICABA_ID,
            itemName: 'Detergente',
            quantity: 3,
            assigneeId: purchased ? MOCK_MORADOR_ID : null,
            isPurchased: purchased,
            createdById: 'user-carla',
            purchasedById: purchased ? MOCK_MORADOR_ID : null,
            createdBy: { id: 'user-carla', name: 'Carla Mendes' },
            assignee: purchased ? { id: MOCK_MORADOR_ID, name: 'Bruno Lima' } : null,
            purchasedBy: purchased ? { id: MOCK_MORADOR_ID, name: 'Bruno Lima' } : null,
            purchasedAt: purchased ? toUtcWithoutOffset(new Date()) : null,
          },
        ]);
      }),
    );

    renderWithProviders(undefined, { route: '/mercado' });
    await screen.findByText('Detergente', {}, { timeout: 4000 });

    await user.click(within(getItemCard('Detergente')).getByRole('checkbox'));
    // Troca o filtro ANTES da mutation resolver
    await user.click(screen.getByRole('radio', { name: 'Só os meus' }));
    await user.click(screen.getByRole('radio', { name: 'Todos' }));

    // Agora resolve a mutation
    releasePurchase();

    await waitFor(
      () => {
        const done = screen.getByRole('region', {
          name: 'Comprados nos últimos 7 dias',
        });
        expect(within(done).getByText('Detergente')).toBeInTheDocument();
      },
      { timeout: 4000 },
    );
    expect(screen.queryByRole('region', { name: 'Falta comprar' })).toBeNull();
  });

  it('uses motion-safe:transition-transform on the purchased accordion chevron', async () => {
    renderWithProviders(undefined, { route: '/mercado' });
    const toggleBtn = await screen.findByRole(
      'button',
      { name: /comprados nos últimos 7 dias/i },
      { timeout: 4000 },
    );
    const chevron = toggleBtn.querySelector('svg');
    expect(chevron).not.toBeNull();
    expect(chevron).toHaveClass('motion-safe:transition-transform');
    expect(chevron).not.toHaveClass('transition-transform');
  });

  it('shows inline alert inside "Comprei mesmo assim" dialog on purchase error and clears it on close/reopen', async () => {
    const user = userEvent.setup({ delay: null });
    server.use(
      http.put('/api/houses/:houseId/groceries/:itemId/purchase', () =>
        HttpResponse.json({ error: 'item already purchased' }, { status: 409 }),
      ),
    );

    renderWithProviders(undefined, { route: '/mercado' });
    await screen.findByText('Café 500 g', {}, { timeout: 4000 });

    await user.click(within(getItemCard('Café 500 g')).getByRole('checkbox'));
    const dialog = await screen.findByRole('dialog', {
      name: 'Comprei mesmo assim',
    });

    await user.click(
      within(dialog).getByRole('button', { name: 'Comprei mesmo assim' }),
    );

    const dialogAlert = await within(dialog).findByRole(
      'alert',
      {},
      { timeout: 4000 },
    );
    expect(dialogAlert).toHaveTextContent(
      translateApiError('item already purchased'),
    );
    expect(
      screen.getByRole('dialog', { name: 'Comprei mesmo assim' }),
    ).toBeInTheDocument();

    // Fechar e reabrir limpa o erro anterior
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    await user.click(within(getItemCard('Café 500 g')).getByRole('checkbox'));
    const reopenDialog = await screen.findByRole('dialog', {
      name: 'Comprei mesmo assim',
    });
    expect(within(reopenDialog).queryByRole('alert')).toBeNull();
  });
});
