import { QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { translateApiError } from '../../../api/errors';
import {
  computeEqualSplitCents,
  convertBpsToCents,
  expenseSummarySchema,
  hasOtherMemberPayments,
  markSplitNotReceived,
  parseUtcDateTime,
  proposeSplit,
  splitTypeSchema,
  toCents,
  updateExpense,
  voteSplit,
  type Expense,
} from '../../../api/expenses';
import { ApiError, refreshAccessToken } from '../../../auth/apiClient';
import { createQueryClient } from '../../../api/queryClient';
import { queryKeys } from '../../../api/queryKeys';
import type { ExpensePrefill } from '../../../api/types';
import { SessionProvider } from '../../../auth/SessionContext';
import { ToastProvider } from '../../../components/Toast';
import {
  HOUSE_JABUTICABA_ID,
  MOCK_MORADOR_ID,
  seedSession,
} from '../../../mocks/db';
import { resetExpensesMocks } from '../../../mocks/handlers/expenses';
import { server } from '../../../mocks/server';
import { renderWithProviders } from '../../../test/renderWithProviders';
import { AppRoutes } from '../../router';

function loginAsBruno() {
  seedSession({}, MOCK_MORADOR_ID);
}

/** jsdom não implementa `Blob.text()`; o FileReader dele funciona. */
function readBlobAsText(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(blob);
  });
}

describe('F7 — Contas, Despesa e Nova despesa', () => {
  beforeEach(() => {
    resetExpensesMocks();
  });

  it('calcula divisão igual e percentual em centavos inteiros fechando o resto no pagador sem drift', () => {
    // 10,00 dividido em 3 (33,34% / 33,33% / 33,33%): resto de 1 centavo fica no pagador
    const threeWay = convertBpsToCents(
      1000,
      ['u1', 'u2', 'u3'],
      { u1: 3334, u2: 3333, u3: 3333 },
      'u1',
    );
    expect(threeWay).toEqual({ u1: 334, u2: 333, u3: 333 });
    expect(threeWay.u1 + threeWay.u2 + threeWay.u3).toBe(1000);

    // 10,01 com 3º morador excluído (0%): 0% nunca recebe resto; resto vai para o pagador (u2)
    const withZero = convertBpsToCents(
      1001,
      ['u1', 'u2', 'u3'],
      { u1: 5000, u2: 5000, u3: 0 },
      'u2',
    );
    expect(withZero).toEqual({ u1: 500, u2: 501, u3: 0 });
    expect(withZero.u1 + withZero.u2 + withZero.u3).toBe(1001);

    // Divisão igual de R$ 100,00 por 3 fecha centavo extra no pagador
    const equal = computeEqualSplitCents(10000, ['u1', 'u2', 'u3'], 'u2');
    expect(equal).toEqual({ u1: 3333, u2: 3334, u3: 3333 });
  });

  it('interpreta LocalDateTime sem offset como UTC e traduz erros exclusivos de despesas', () => {
    const parsed = parseUtcDateTime('2026-11-26T18:45:00');
    expect(parsed?.toISOString()).toBe('2026-11-26T18:45:00.000Z');

    expect(translateApiError('expense already has payments')).toMatch(
      /pagamentos registrados/i,
    );
    expect(translateApiError('split must add up to the total')).toMatch(
      /soma das parcelas/i,
    );
    expect(translateApiError('Failed to save expense attachment')).toMatch(
      /salvar o comprovante/i,
    );
  });

  it(
    'exibe resumo por credor, transparência da casa e TanStack Table com busca e ordenação',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();

      renderWithProviders(undefined, { route: '/contas' });

      // Resumo por credor
      await screen.findByRole('heading', { name: 'Contas' }, { timeout: 4000 });
      const myDebtsList = await screen.findByRole(
        'list',
        { name: /suas dívidas por credor/i },
        { timeout: 4000 },
      );
      expect(
        within(myDebtsList).getByText(/Para Carla Mendes/i),
      ).toBeInTheDocument();
      expect(within(myDebtsList).getByText(/R\$\s*100,00/)).toBeInTheDocument();

      const owedList = screen.getByRole('list', {
        name: /valores que te devem/i,
      });
      expect(
        within(owedList).getByText(/Carla Mendes te deve/i),
      ).toBeInTheDocument();
      expect(within(owedList).getByText(/R\$\s*910,00/)).toBeInTheDocument();

      // Transparência por morador
      expect(screen.getByText(/4 de 5 pagas/i)).toBeInTheDocument();
      expect(screen.getByText(/3 de 5 pagas/i)).toBeInTheDocument();

      // TanStack Table no desktop: busca + ordenação por valor
      const table = screen.getByRole('table');
      expect(within(table).getAllByRole('row')).toHaveLength(6); // header + 5 despesas

      const searchInput = screen.getByRole('searchbox', {
        name: /buscar despesas/i,
      });
      await user.type(searchInput, 'Aluguel');
      expect(within(table).getAllByRole('row')).toHaveLength(2);
      expect(within(table).getByText('Aluguel')).toBeInTheDocument();

      await user.clear(searchInput);
      expect(within(table).getAllByRole('row')).toHaveLength(6);

      // TanStack Table ordena colunas numéricas desc primeiro (Aluguel R$ 1.700,00),
      // e no segundo clique asc (Internet R$ 120,00).
      const valorHeaderButton = within(table).getByRole('button', {
        name: /valor/i,
      });
      await user.click(valorHeaderButton);
      let bodyRows = within(table).getAllByRole('row').slice(1);
      expect(within(bodyRows[0]).getByText('Aluguel')).toBeInTheDocument();

      await user.click(valorHeaderButton);
      bodyRows = within(table).getAllByRole('row').slice(1);
      expect(within(bodyRows[0]).getByText('Internet')).toBeInTheDocument();
    },
    15_000,
  );

  it(
    'ação rápida "Paguei" registra pagamento no prazo (+10 pontos) e invalida dashboard e points',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      const queryClient = createQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      renderWithProviders(undefined, { route: '/contas', queryClient });

      const table = await screen.findByRole('table', {}, { timeout: 4000 });
      const payButton = within(table).getByRole('button', {
        name: /paguei gás/i,
      });
      await user.click(payButton);

      expect(
        await screen.findByText(/\+10 pontos por pagar até o vencimento/i),
      ).toBeInTheDocument();

      await waitFor(() => {
        expect(invalidateSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            queryKey: queryKeys.expenses(HOUSE_JABUTICABA_ID),
          }),
        );
        expect(invalidateSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            queryKey: queryKeys.expenseSummary(HOUSE_JABUTICABA_ID),
          }),
        );
        expect(invalidateSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            queryKey: queryKeys.dashboard(HOUSE_JABUTICABA_ID),
          }),
        );
        expect(invalidateSpy).toHaveBeenCalledWith(
          expect.objectContaining({
            queryKey: queryKeys.points,
          }),
        );
      });

      expect(
        await screen.findByText(/você não tem dívidas em aberto/i),
      ).toBeInTheDocument();
    },
    15_000,
  );

  it(
    'permite ao pagador confirmar "Recebi" na tela de detalhe da despesa',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();

      renderWithProviders(undefined, { route: '/contas/exp-luz' });

      expect(
        await screen.findByRole('heading', { name: 'Conta de luz' }, { timeout: 4000 }),
      ).toBeInTheDocument();

      const recebiBtn = screen.getByRole('button', { name: /^recebi$/i });
      await user.click(recebiBtn);

      expect(
        await screen.findByText(/recebimento de carla mendes confirmado/i),
      ).toBeInTheDocument();

      await waitFor(() => {
        expect(
          screen.queryByRole('button', { name: /^recebi$/i }),
        ).not.toBeInTheDocument();
      });
    },
    15_000,
  );

  it(
    'permite ao pagador marcar "Não recebi" com diálogo de confirmação e invalida points e dashboard',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      const queryClient = createQueryClient();
      const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

      renderWithProviders(undefined, { route: '/contas/exp-luz', queryClient });

      expect(
        await screen.findByRole('heading', { name: 'Conta de luz' }, { timeout: 4000 }),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /não recebi/i }));

      const dialog = await screen.findByRole('dialog');
      expect(
        within(dialog).getByText(/marcar como não recebido/i),
      ).toBeInTheDocument();
      expect(within(dialog).getByText(/\+10 pontos/i)).toBeInTheDocument();

      await user.click(
        within(dialog).getByRole('button', { name: /confirmar não recebimento/i }),
      );

      expect(
        await screen.findByText(/reaberta como não recebida/i),
      ).toBeInTheDocument();
      expect(await screen.findByText(/^em aberto$/i)).toBeInTheDocument();

      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({ queryKey: queryKeys.points }),
      );
      expect(invalidateSpy).toHaveBeenCalledWith(
        expect.objectContaining({
          queryKey: queryKeys.dashboard(HOUSE_JABUTICABA_ID),
        }),
      );
    },
    15_000,
  );

  it(
    'permite propor divisão personalizada em % tirando morador (0) e votar em proposta pendente',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();

      // 1) Propor divisão em % com Carla zerada (0%) em Aluguel (R$ 1.700,00)
      const firstRender = renderWithProviders(undefined, {
        route: '/contas/exp-aluguel',
      });

      expect(
        await screen.findByRole('heading', { name: 'Aluguel' }, { timeout: 4000 }),
      ).toBeInTheDocument();

      await user.click(
        screen.getByRole('button', { name: /propor divisão personalizada/i }),
      );

      // Troca para modo %
      await user.click(screen.getByRole('radio', { name: /em %/i }));

      // Tira Carla da conta (valor 0)
      await user.click(
        screen.getByRole('button', { name: /tirar carla mendes da conta/i }),
      );
      expect(screen.getByText(/fora desta conta/i)).toBeInTheDocument();

      // Soma fica incompleta até fechar no pagador
      expect(screen.getByText(/faltam 50,00%/i)).toBeInTheDocument();
      const submitBtn = screen.getByRole('button', {
        name: /enviar proposta de divisão/i,
      });
      expect(submitBtn).toBeDisabled();

      // Fecha diferença no pagador (Bruno vai para 100% -> R$ 1.700,00)
      await user.click(
        screen.getByRole('button', { name: /fechar diferença no pagador/i }),
      );
      expect(submitBtn).toBeEnabled();

      await user.click(submitBtn);
      expect(
        await screen.findByText(
          /proposta de divisão em votação/i,
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();

      firstRender.unmount();

      // 2) Votar para aprovar a proposta pendente em Internet (Carla já aprovou no seed)
      renderWithProviders(undefined, { route: '/contas/exp-internet' });

      expect(
        await screen.findByRole('heading', { name: 'Internet' }, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/proposta de divisão em votação/i),
      ).toBeInTheDocument();

      await user.click(
        screen.getByRole('button', { name: /aprovar proposta/i }),
      );

      expect(
        await screen.findByText(/proposta aprovada/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(
        await screen.findByText(/^divisão personalizada$/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(splitTypeSchema.parse('CUSTOM_APPROVED')).toBe('CUSTOM_APPROVED');
      expect(() => splitTypeSchema.parse('CUSTOM')).toThrow();
      expect(screen.getByText(/R\$\s*80,00/)).toBeInTheDocument();
      expect(screen.getByText(/R\$\s*40,00/)).toBeInTheDocument();
    },
    15_000,
  );

  it(
    'bloqueia editar/excluir após pagamento (UI e erro 409) mas permite alterar recorrência (PUT /recurrence)',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();

      // Em exp-luz, Carla já pagou: editar/excluir desabilitados, mas recorrência funciona!
      const firstRender = renderWithProviders(undefined, {
        route: '/contas/exp-luz',
      });

      expect(
        await screen.findByRole(
          'heading',
          { name: 'Conta de luz' },
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/edição e exclusão bloqueadas/i),
      ).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /^editar$/i })).toBeDisabled();
      expect(screen.getByRole('button', { name: /^excluir$/i })).toBeDisabled();

      // Atualiza dia da recorrência mesmo com parcela paga (fração é arredondada para inteiro)
      const dayInput = screen.getByRole('spinbutton', { name: /dia do mês/i });
      await user.clear(dayInput);
      await user.type(dayInput, '14,6');
      await user.click(
        screen.getByRole('button', { name: /salvar recorrência/i }),
      );

      expect(
        await screen.findByText(
          /recorrência salva para todo dia 15/i,
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
      expect(screen.getByText(/^todo dia 15$/i)).toBeInTheDocument();

      firstRender.unmount();

      // Simula corrida 409 ao excluir exp-aluguel
      server.use(
        http.delete('/api/houses/:houseId/expenses/:expenseId', () =>
          HttpResponse.json(
            { error: 'expense already has payments' },
            { status: 409 },
          ),
        ),
      );

      renderWithProviders(undefined, { route: '/contas/exp-aluguel' });
      expect(
        await screen.findByRole('heading', { name: 'Aluguel' }, { timeout: 4000 }),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: /^excluir$/i }));
      const dialog = await screen.findByRole('dialog');
      await user.click(
        within(dialog).getByRole('button', { name: /excluir despesa/i }),
      );

      expect(
        await screen.findByText(
          /já tem pagamentos registrados e não pode ser alterada ou excluída/i,
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
    },
    15_000,
  );

  it(
    'NovaDespesaPage consome ExpensePrefill via location.state e encadeia POST /expenses + POST /propose-split',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      const queryClient = createQueryClient();

      const prefill: ExpensePrefill = {
        title: 'Compras do mercado',
        itemsSummary: 'Café 500 g × 2, Ovos × 2',
        totalAmount: 145.5,
      };

      render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter
            initialEntries={[{ pathname: '/contas/nova', state: prefill }]}
          >
            <ToastProvider>
              <SessionProvider>
                <AppRoutes />
              </SessionProvider>
            </ToastProvider>
          </MemoryRouter>
        </QueryClientProvider>,
      );

      expect(
        await screen.findByText(
          /preenchido a partir do mercado/i,
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
      expect(
        screen.getByText(/café 500 g × 2, ovos × 2/i),
      ).toBeInTheDocument();

      const titleInput = screen.getByLabelText(/título da despesa/i);
      const amountInput = screen.getByLabelText(/valor total/i);
      expect(titleInput).toHaveValue('Compras do mercado');
      expect(amountInput).toHaveValue('145,50');

      // Escolhe divisão personalizada (encadeia POST /expenses -> POST /propose-split)
      await user.click(screen.getByRole('radio', { name: /personalizada/i }));
      expect(
        await screen.findByText(/soma fechada/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();

      await user.click(
        screen.getByRole('button', { name: /criar despesa e propor divisão/i }),
      );

      expect(
        await screen.findByRole(
          'heading',
          { name: 'Compras do mercado' },
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
      expect(
        await screen.findByText(
          /proposta de divisão em votação/i,
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
    },
    15_000,
  );

  it(
    'exibe erro 409 traduzido em pt-BR ao tentar ativar recorrência em ocorrência filha gerada',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();

      renderWithProviders(undefined, { route: '/contas/exp-condominio' });

      expect(
        await screen.findByRole(
          'heading',
          { name: 'Condomínio' },
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();

      await user.click(screen.getByRole('switch', { name: /repetir todo mês/i }));
      await user.click(
        screen.getByRole('button', { name: /salvar recorrência/i }),
      );

      expect(
        await screen.findByText(
          /altere a recorrência na despesa original, não nesta ocorrência gerada/i,
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();

      // Com pagamento da Carla, PUT /expenses/:id checa pagamentos antes de generatedOccurrence (409 "expense already has payments")
      await expect(
        updateExpense(HOUSE_JABUTICABA_ID, 'exp-condominio', {
          title: 'Condomínio',
          totalAmount: 300,
          dueDate: '2026-12-10',
          paidById: MOCK_MORADOR_ID,
          recurrenceActive: true,
          recurringDay: 10,
        }),
      ).rejects.toThrow(
        /esta despesa já tem pagamentos registrados e não pode ser alterada ou excluída/i,
      );

      // Sem pagamento de terceiros, PUT /expenses/:id atinge o bloqueio de ocorrência gerada
      await markSplitNotReceived(
        HOUSE_JABUTICABA_ID,
        'exp-condominio',
        'split-condominio-carla',
      );

      await expect(
        updateExpense(HOUSE_JABUTICABA_ID, 'exp-condominio', {
          title: 'Condomínio',
          totalAmount: 300,
          dueDate: '2026-12-10',
          paidById: MOCK_MORADOR_ID,
          recurrenceActive: true,
          recurringDay: 10,
        }),
      ).rejects.toThrow(
        /altere a recorrência na despesa original, não nesta ocorrência gerada/i,
      );
    },
    15_000,
  );

  it(
    'CustomSplitEditor sincroniza centavos ao alterar valor total de 0 para >0 em NovaDespesaPage e helpers aceitam nulos/isenções',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();

      // hasOtherMemberPayments ignora cotas isentas (amountDue === 0)
      const exemptPaidExpense: Expense = {
        id: 'exp-exempt',
        houseId: HOUSE_JABUTICABA_ID,
        title: 'Teste',
        totalAmount: 100,
        dueDate: '2026-12-01',
        hasAttachment: false,
        splitType: 'CUSTOM_APPROVED',
        paidBy: { id: MOCK_MORADOR_ID, name: 'Bruno Lima' },
        createdById: MOCK_MORADOR_ID,
        recurringDay: null,
        recurrenceActive: false,
        splits: [
          {
            id: 's1',
            userId: MOCK_MORADOR_ID,
            userName: 'Bruno Lima',
            amountDue: 100,
            proposedAmountDue: null,
            isPaid: true,
            paidAt: null,
            receivedConfirmedAt: null,
          },
          {
            id: 's2',
            userId: 'user-carla',
            userName: 'Carla Mendes',
            amountDue: 0,
            proposedAmountDue: null,
            isPaid: true,
            paidAt: null,
            receivedConfirmedAt: null,
          },
        ],
      };
      expect(hasOtherMemberPayments(exemptPaidExpense)).toBe(false);

      // expenseSummarySchema aceita nomes nulos vindos de names.get(...)
      expect(
        expenseSummarySchema.parse({
          myDebts: [{ creditorId: 'u1', creditorName: null, amount: 50 }],
          owedToMe: [{ debtorId: 'u2', debtorName: null, amount: 25 }],
          members: [
            {
              userId: 'u1',
              name: null,
              paidCount: 1,
              totalCount: 2,
              openAmount: 50,
            },
          ],
        }).myDebts[0].creditorName,
      ).toBeNull();

      renderWithProviders(undefined, { route: '/contas/nova' });

      expect(
        await screen.findByRole(
          'heading',
          { name: 'Nova despesa' },
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();

      // Seleciona "Personalizada" com valor total ainda zerado/vazio e depois informa 100
      await user.click(screen.getByRole('radio', { name: /personalizada/i }));
      const amountInput = screen.getByLabelText(/valor total/i);
      await user.type(amountInput, '100');

      expect(
        await screen.findByText(/soma fechada: R\$\s*100,00/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
    },
    15_000,
  );
  // -------------------------------------------------------------------------
  // Correção Nível 3 — Rodada 1
  // -------------------------------------------------------------------------

  it('helpers de divisão não confundem userId com chaves do protótipo', () => {
    const equal = computeEqualSplitCents(1000, ['__proto__', 'constructor'], null);
    expect(Object.prototype.hasOwnProperty.call(equal, '__proto__')).toBe(true);
    expect(Object.getOwnPropertyDescriptor(equal, '__proto__')?.value).toBe(500);
    expect(Object.getOwnPropertyDescriptor(equal, 'constructor')?.value).toBe(500);

    // Sem percentual informado para "constructor": 0, nunca NaN.
    const bps = convertBpsToCents(1000, ['constructor', 'u1'], { u1: 10_000 }, 'u1');
    expect(Object.getOwnPropertyDescriptor(bps, 'constructor')?.value).toBe(0);
    expect(bps.u1).toBe(1000);
  });

  it(
    'soma os totais do resumo em centavos inteiros (sem drift de float)',
    async () => {
      loginAsBruno();
      server.use(
        http.get('/api/houses/:houseId/expenses/summary', () =>
          HttpResponse.json({
            myDebts: [
              { creditorId: 'c1', creditorName: 'Carla Mendes', amount: 33.333 },
              { creditorId: 'c2', creditorName: 'Diego Souza', amount: 33.333 },
              { creditorId: 'c3', creditorName: 'Eva Rocha', amount: 33.333 },
            ],
            owedToMe: [
              { debtorId: 'd1', debtorName: 'Carla Mendes', amount: 0.105 },
              { debtorId: 'd2', debtorName: 'Diego Souza', amount: 0.105 },
            ],
            members: [],
          }),
        ),
      );

      renderWithProviders(undefined, { route: '/contas' });

      const myDebtsList = await screen.findByRole(
        'list',
        { name: /suas dívidas por credor/i },
        { timeout: 4000 },
      );
      // Cada linha mostra R$ 33,33; o total precisa ser a soma do que se vê.
      expect(within(myDebtsList).getAllByText(/R\$\s*33,33/)).toHaveLength(3);
      expect(screen.getByText(/^R\$\s*99,99$/)).toBeInTheDocument();
      expect(screen.queryByText(/^R\$\s*100,00$/)).toBeNull();
      expect(screen.getByText(/^R\$\s*0,22$/)).toBeInTheDocument();
    },
    15_000,
  );

  it(
    'cria despesa "1.500" enviando 1500.00, separa formato inválido de zero e arredonda o dia da recorrência',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      const bodies: Array<Record<string, unknown>> = [];
      server.use(
        http.post('/api/houses/:houseId/expenses', async ({ request }) => {
          bodies.push((await request.clone().json()) as Record<string, unknown>);
          // sem retorno: segue para o handler padrão do mock
        }),
      );

      renderWithProviders(undefined, { route: '/contas/nova' });
      await screen.findByRole('heading', { name: 'Nova despesa' }, { timeout: 4000 });

      await user.type(screen.getByLabelText(/título da despesa/i), 'Aluguel extra');
      const amountInput = screen.getByLabelText(/valor total/i);
      const submit = screen.getByRole('button', { name: /lançar despesa/i });

      // Formato ambíguo: mensagem de formato, não de zero
      await user.type(amountInput, '1.50');
      await user.click(submit);
      expect(
        await screen.findByText(/formato/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/maior que zero/i)).toBeNull();

      // Zero: mensagem de zero
      await user.clear(amountInput);
      await user.type(amountInput, '0,00');
      await user.click(submit);
      expect(
        await screen.findByText(/maior que zero/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(bodies).toHaveLength(0);

      // Milhar com ponto
      await user.clear(amountInput);
      await user.type(amountInput, '1.500');

      // Prévia da divisão igual já usa o valor correto (2 moradores)
      expect(
        await screen.findAllByText(/R\$\s*750,00/, {}, { timeout: 4000 }),
      ).not.toHaveLength(0);

      await user.click(screen.getByRole('switch', { name: /repetir todo mês/i }));
      const dayInput = screen.getByRole('spinbutton', { name: 'Dia do mês' });
      await user.clear(dayInput);
      await user.type(dayInput, '10,6');
      await user.tab();

      await user.click(submit);

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(bodies[0].totalAmount).toBe(1500);
      expect(Number.isInteger(bodies[0].recurringDay)).toBe(true);
      expect(bodies[0].recurringDay).toBe(11);
      expect(bodies[0].recurrenceActive).toBe(true);
      expect(bodies[0]).not.toHaveProperty('attachmentBase64');
    },
    15_000,
  );

  it(
    'editar despesa lê "1.500" como 1500.00 e rejeita formato ambíguo com mensagem de formato',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      const bodies: Array<Record<string, unknown>> = [];
      server.use(
        http.put('/api/houses/:houseId/expenses/:expenseId', async ({ request }) => {
          bodies.push((await request.clone().json()) as Record<string, unknown>);
        }),
      );

      renderWithProviders(undefined, { route: '/contas/exp-aluguel' });
      await screen.findByRole('heading', { name: 'Aluguel' }, { timeout: 4000 });

      await user.click(screen.getByRole('button', { name: /^editar$/i }));
      const panel = await screen.findByRole('dialog', { name: /editar despesa/i });
      const amountInput = within(panel).getByLabelText(/valor total/i);
      expect(amountInput).toHaveValue('1700,00');

      await user.clear(amountInput);
      await user.type(amountInput, '1.50');
      await user.click(within(panel).getByRole('button', { name: /salvar alterações/i }));
      expect(
        await within(panel).findByText(/formato/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(bodies).toHaveLength(0);

      await user.clear(amountInput);
      await user.type(amountInput, '1.500');
      await user.click(within(panel).getByRole('button', { name: /salvar alterações/i }));

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(bodies[0].totalAmount).toBe(1500);
    },
    15_000,
  );

  it(
    'anexa comprovante em Nova despesa enviando attachmentBase64 e valida tamanho em pt-BR',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      const bodies: Array<Record<string, unknown>> = [];
      server.use(
        http.post('/api/houses/:houseId/expenses', async ({ request }) => {
          bodies.push((await request.clone().json()) as Record<string, unknown>);
        }),
      );

      renderWithProviders(undefined, { route: '/contas/nova' });
      await screen.findByRole('heading', { name: 'Nova despesa' }, { timeout: 4000 });

      await user.type(screen.getByLabelText(/título da despesa/i), 'Conta de água');
      await user.type(screen.getByLabelText(/valor total/i), '80,00');

      const fileInput = screen.getByLabelText(/anexar boleto ou comprovante/i);
      expect(fileInput).toHaveAttribute('type', 'file');

      // Arquivo vazio: erro pt-BR e nada anexado
      const emptyFile = new File([], 'vazio.pdf', { type: 'application/pdf' });
      await user.upload(fileInput, emptyFile);
      expect(
        await screen.findByText(/está vazio/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/vazio\.pdf/)).toBeNull();

      // Arquivo acima do limite: erro pt-BR e nada anexado
      const huge = new File([new Uint8Array(5 * 1024 * 1024 + 1)], 'grande.pdf', {
        type: 'application/pdf',
      });
      await user.upload(fileInput, huge);
      expect(
        await screen.findByText(/até 5 MB/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/grande\.pdf/)).toBeNull();

      const boleto = new File(['%PDF-1.4 boleto'], 'boleto-agua.pdf', {
        type: 'application/pdf',
      });
      await user.upload(screen.getByLabelText(/anexar boleto ou comprovante/i), boleto);
      expect(
        await screen.findByText(/boleto-agua\.pdf/, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(screen.queryByText(/até 5 MB/i)).toBeNull();

      await user.click(screen.getByRole('button', { name: /lançar despesa/i }));

      await waitFor(() => expect(bodies).toHaveLength(1));
      expect(bodies[0].attachmentBase64).toBe(btoa('%PDF-1.4 boleto'));

      // Detalhe da despesa criada oferece o download
      expect(
        await screen.findByRole('heading', { name: 'Conta de água' }, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('button', { name: /baixar comprovante/i }),
      ).toBeInTheDocument();
    },
    15_000,
  );

  it(
    'baixa o comprovante no detalhe com GET autenticado e object URL revogada',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      const attachmentRequests: Array<{ url: string; auth: string | null }> = [];
      const onStart = ({ request }: { request: Request }) => {
        if (request.url.includes('/attachment')) {
          attachmentRequests.push({
            url: request.url,
            auth: request.headers.get('Authorization'),
          });
        }
      };
      server.events.on('request:start', onStart);

      const originalCreateObjectURL = Object.getOwnPropertyDescriptor(
        URL,
        'createObjectURL',
      );
      const originalRevokeObjectURL = Object.getOwnPropertyDescriptor(
        URL,
        'revokeObjectURL',
      );
      const createObjectURL = vi.fn((blob: Blob) => {
        void blob;
        return 'blob:comprovante-teste';
      });
      const revokeObjectURL = vi.fn();
      Object.defineProperty(URL, 'createObjectURL', {
        value: createObjectURL,
        configurable: true,
        writable: true,
      });
      Object.defineProperty(URL, 'revokeObjectURL', {
        value: revokeObjectURL,
        configurable: true,
        writable: true,
      });
      const anchorDownloads: string[] = [];
      const clickSpy = vi
        .spyOn(HTMLAnchorElement.prototype, 'click')
        .mockImplementation(function (this: HTMLAnchorElement) {
          anchorDownloads.push(`${this.download}|${this.href}`);
        });

      try {
        renderWithProviders(undefined, { route: '/contas/exp-luz' });
        await screen.findByRole('heading', { name: 'Conta de luz' }, { timeout: 4000 });

        await user.click(screen.getByRole('button', { name: /baixar comprovante/i }));

        await waitFor(() => expect(createObjectURL).toHaveBeenCalledTimes(1));
        expect(attachmentRequests).toHaveLength(1);
        expect(attachmentRequests[0].url).toMatch(
          new RegExp(`/api/houses/${HOUSE_JABUTICABA_ID}/expenses/exp-luz/attachment$`),
        );
        expect(attachmentRequests[0].url).not.toMatch(/token/i);
        expect(attachmentRequests[0].auth).toMatch(/^Bearer /);

        const blob = createObjectURL.mock.calls[0][0];
        expect(blob.type).toBe('application/pdf');
        expect((await readBlobAsText(blob)).startsWith('%PDF')).toBe(true);

        expect(clickSpy).toHaveBeenCalledTimes(1);
        expect(anchorDownloads[0]).toMatch(
          /^comprovante-conta-de-luz\.pdf\|blob:comprovante-teste$/,
        );
        await waitFor(() =>
          expect(revokeObjectURL).toHaveBeenCalledWith('blob:comprovante-teste'),
        );
      } finally {
        server.events.removeListener('request:start', onStart);
        clickSpy.mockRestore();
        if (originalCreateObjectURL) {
          Object.defineProperty(URL, 'createObjectURL', originalCreateObjectURL);
        } else {
          Reflect.deleteProperty(URL, 'createObjectURL');
        }
        if (originalRevokeObjectURL) {
          Object.defineProperty(URL, 'revokeObjectURL', originalRevokeObjectURL);
        } else {
          Reflect.deleteProperty(URL, 'revokeObjectURL');
        }
      }
    },
    15_000,
  );

  it(
    'mostra erro pt-BR quando o comprovante não existe mais',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      server.use(
        http.get('/api/houses/:houseId/expenses/:expenseId/attachment', () =>
          HttpResponse.json({ error: 'Attachment not found' }, { status: 404 }),
        ),
      );

      renderWithProviders(undefined, { route: '/contas/exp-luz' });
      await screen.findByRole('heading', { name: 'Conta de luz' }, { timeout: 4000 });
      await user.click(screen.getByRole('button', { name: /baixar comprovante/i }));

      expect(
        await screen.findByText(/comprovante não foi encontrado/i, {}, { timeout: 4000 }),
      ).toBeInTheDocument();
    },
    15_000,
  );

  // -------------------------------------------------------------------------
  // Correção Nível 3 — Rodada 2
  // -------------------------------------------------------------------------

  it(
    'links de título das despesas na lista mobile possuem alvo de toque >= 44px (min-h-11)',
    async () => {
      loginAsBruno();
      renderWithProviders(undefined, { route: '/contas' });

      const mobileList = await screen.findByRole(
        'list',
        { name: /lista de despesas/i },
        { timeout: 4000 },
      );
      const expenseLinks = within(mobileList).getAllByRole('link');
      expect(expenseLinks.length).toBeGreaterThan(0);
      for (const link of expenseLinks) {
        expect(link).toHaveClass('min-h-11');
      }
    },
    15_000,
  );

  it(
    'exibe erros de "Marcar como não recebido?" e "Excluir despesa?" dentro do próprio Dialog e limpa ao fechar/reabrir',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();

      // 1) Erro dentro do Dialog "Marcar como não recebido?"
      server.use(
        http.put(
          '/api/houses/:houseId/expenses/:expenseId/splits/:splitId/not-received',
          () => HttpResponse.json({ error: 'Failed to reopen split' }, { status: 500 }),
        ),
      );

      const firstRender = renderWithProviders(undefined, {
        route: '/contas/exp-luz',
      });
      await screen.findByRole('heading', { name: 'Conta de luz' }, { timeout: 4000 });

      await user.click(screen.getByRole('button', { name: /não recebi/i }));
      let notReceivedDialog = await screen.findByRole('dialog', {
        name: /marcar como não recebido/i,
      });
      await user.click(
        within(notReceivedDialog).getByRole('button', {
          name: /confirmar não recebimento/i,
        }),
      );

      expect(
        await within(notReceivedDialog).findByRole('alert', {}, { timeout: 4000 }),
      ).toBeInTheDocument();
      expect(
        screen.getByRole('dialog', { name: /marcar como não recebido/i }),
      ).toBeInTheDocument();

      // Fechar e reabrir limpa o erro anterior
      await user.click(
        within(notReceivedDialog).getByRole('button', { name: /cancelar/i }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      await user.click(screen.getByRole('button', { name: /não recebi/i }));
      notReceivedDialog = await screen.findByRole('dialog', {
        name: /marcar como não recebido/i,
      });
      expect(within(notReceivedDialog).queryByRole('alert')).toBeNull();

      firstRender.unmount();

      // 2) Erro dentro do Dialog "Excluir despesa?"
      server.use(
        http.delete('/api/houses/:houseId/expenses/:expenseId', () =>
          HttpResponse.json(
            { error: 'expense already has payments' },
            { status: 409 },
          ),
        ),
      );

      renderWithProviders(undefined, { route: '/contas/exp-aluguel' });
      await screen.findByRole('heading', { name: 'Aluguel' }, { timeout: 4000 });

      await user.click(screen.getByRole('button', { name: /^excluir$/i }));
      let deleteDialog = await screen.findByRole('dialog', {
        name: /excluir despesa/i,
      });
      await user.click(
        within(deleteDialog).getByRole('button', { name: /excluir despesa/i }),
      );

      const deleteAlert = await within(deleteDialog).findByRole(
        'alert',
        {},
        { timeout: 4000 },
      );
      expect(deleteAlert).toHaveTextContent(
        /já tem pagamentos registrados e não pode ser alterada ou excluída/i,
      );
      expect(
        screen.getByRole('dialog', { name: /excluir despesa/i }),
      ).toBeInTheDocument();

      // Fechar e reabrir limpa o erro anterior
      await user.click(
        within(deleteDialog).getByRole('button', { name: /cancelar/i }),
      );
      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

      await user.click(screen.getByRole('button', { name: /^excluir$/i }));
      deleteDialog = await screen.findByRole('dialog', {
        name: /excluir despesa/i,
      });
      expect(within(deleteDialog).queryByRole('alert')).toBeNull();
    },
    15_000,
  );

  // -------------------------------------------------------------------------
  // Correção Nível 3 — Rodada 3
  // -------------------------------------------------------------------------

  it(
    'cartão "Você deve" usa contraste WCAG AA sólido (text-fundo e bg-tomate-escuro)',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      let releaseSummary!: () => void;
      const summaryGate = new Promise<void>((resolve) => {
        releaseSummary = resolve;
      });
      server.use(
        http.get('/api/houses/:houseId/expenses/summary', async () => {
          await summaryGate;
        }),
      );

      try {
        renderWithProviders(undefined, { route: '/contas' });

        const loadingLabel = await screen.findByText(
          'Você deve',
          {},
          { timeout: 4000 },
        );
        expect(loadingLabel).toHaveClass('text-fundo');
        expect(loadingLabel).not.toHaveClass('text-fundo/90');

        const card = loadingLabel.closest('div');
        expect(card).not.toBeNull();
        const loadingText = within(card as HTMLElement).getByText(
          /carregando resumo/i,
        );
        expect(loadingText).toHaveClass('text-fundo');
        expect(loadingText).not.toHaveClass('text-fundo/80');

        releaseSummary();

        const debtsList = await screen.findByRole(
          'list',
          { name: /suas dívidas por credor/i },
          { timeout: 4000 },
        );
        const debtItems = within(debtsList).getAllByRole('listitem');
        expect(debtItems.length).toBeGreaterThan(0);
        for (const item of debtItems) {
          expect(item).toHaveClass('bg-tomate-escuro');
          expect(item).not.toHaveClass('bg-fundo/15');
        }

        // Quitar dívida e validar texto do estado vazio
        const table = await screen.findByRole('table', {}, { timeout: 4000 });
        await user.click(
          within(table).getByRole('button', { name: /paguei gás/i }),
        );
        const emptyDebtsMsg = await screen.findByText(
          /tudo em dia! você não tem dívidas em aberto/i,
          {},
          { timeout: 4000 },
        );
        expect(emptyDebtsMsg).toHaveClass('text-fundo');
        expect(emptyDebtsMsg).not.toHaveClass('text-fundo/90');
      } finally {
        releaseSummary();
      }
    },
    15_000,
  );

  it(
    'exibe Alert com retry em DespesaDetalhePage quando GET /expenses falha (não mostra "Despesa não encontrada")',
    async () => {
      loginAsBruno();
      const user = userEvent.setup();
      let shouldFail = true;
      server.use(
        http.get('/api/houses/:houseId/expenses', () => {
          if (shouldFail) {
            return HttpResponse.json(
              { error: 'Internal server error' },
              { status: 500 },
            );
          }
          return undefined;
        }),
      );

      renderWithProviders(undefined, { route: '/contas/exp-luz' });

      const errorAlert = await screen.findByRole('alert', {}, { timeout: 4000 });
      expect(errorAlert).toHaveTextContent(
        /não foi possível carregar a despesa agora/i,
      );
      expect(screen.queryByText(/despesa não encontrada/i)).toBeNull();

      shouldFail = false;
      await user.click(
        within(errorAlert).getByRole('button', { name: /tentar de novo/i }),
      );

      expect(
        await screen.findByRole(
          'heading',
          { name: 'Conta de luz' },
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
    },
    15_000,
  );

  it(
    'links de título das despesas na tabela desktop possuem alvo de toque >= 44px (min-h-11)',
    async () => {
      loginAsBruno();
      renderWithProviders(undefined, { route: '/contas' });

      const table = await screen.findByRole('table', {}, { timeout: 4000 });
      const bodyRows = within(table).getAllByRole('row').slice(1);
      expect(bodyRows.length).toBeGreaterThan(0);
      for (const row of bodyRows) {
        const firstCell = within(row).getAllByRole('cell')[0];
        const titleLink = within(firstCell).getByRole('link');
        expect(titleLink).toHaveClass(
          'self-start',
          'inline-flex',
          'min-h-11',
          'items-center',
        );
      }
    },
    15_000,
  );

  it(
    'rejeita anexo image/svg+xml em NovaDespesaPage com mensagem pt-BR',
    async () => {
      loginAsBruno();
      const user = userEvent.setup({ applyAccept: false });

      renderWithProviders(undefined, { route: '/contas/nova' });
      await screen.findByRole('heading', { name: 'Nova despesa' }, { timeout: 4000 });

      const fileInput = screen.getByLabelText(/anexar boleto ou comprovante/i);
      const svgFile = new File(
        ['<svg xmlns="http://www.w3.org/2000/svg"></svg>'],
        'malicioso.svg',
        { type: 'image/svg+xml' },
      );

      await user.upload(fileInput, svgFile);

      expect(
        await screen.findByText(
          /envie o comprovante em pdf ou imagem \(jpg, png ou webp\)/i,
          {},
          { timeout: 4000 },
        ),
      ).toBeInTheDocument();
      expect(screen.queryByText(/malicioso\.svg/i)).toBeNull();
    },
    15_000,
  );

  it(
    'PUT /expenses preserva CUSTOM_APPROVED ao editar só título ou vencimento e só reseta ao alterar total',
    async () => {
      loginAsBruno();

      // Aprova a proposta pendente (80/40) de exp-internet -> CUSTOM_APPROVED
      const approved = await voteSplit(
        HOUSE_JABUTICABA_ID,
        'exp-internet',
        'APPROVE',
      );
      expect(approved.splitType).toBe('CUSTOM_APPROVED');
      expect(
        approved.splits.find((s) => s.userId === MOCK_MORADOR_ID)?.amountDue,
      ).toBe(80);
      expect(
        approved.splits.find((s) => s.userId === 'user-carla')?.amountDue,
      ).toBe(40);

      // Editar apenas título e vencimento NÃO deve apagar CUSTOM_APPROVED nem recalcular parcelas
      const renamed = await updateExpense(HOUSE_JABUTICABA_ID, 'exp-internet', {
        title: 'Internet fibra',
        dueDate: approved.dueDate,
        totalAmount: approved.totalAmount,
        paidById: approved.paidBy?.id ?? MOCK_MORADOR_ID,
      });
      expect(renamed.title).toBe('Internet fibra');
      expect(renamed.splitType).toBe('CUSTOM_APPROVED');
      expect(
        renamed.splits.find((s) => s.userId === MOCK_MORADOR_ID)?.amountDue,
      ).toBe(80);
      expect(
        renamed.splits.find((s) => s.userId === 'user-carla')?.amountDue,
      ).toBe(40);

      // Alterar o total volta para EQUAL e recalcula as parcelas
      const retotaled = await updateExpense(HOUSE_JABUTICABA_ID, 'exp-internet', {
        title: 'Internet fibra',
        dueDate: approved.dueDate,
        totalAmount: 150,
        paidById: approved.paidBy?.id ?? MOCK_MORADOR_ID,
      });
      expect(retotaled.splitType).toBe('EQUAL');
      expect(
        retotaled.splits.find((s) => s.userId === MOCK_MORADOR_ID)?.amountDue,
      ).toBe(75);
      expect(
        retotaled.splits.find((s) => s.userId === 'user-carla')?.amountDue,
      ).toBe(75);
    },
    15_000,
  );

  it(
    'POST /propose-split PERCENTAGE fecha centavos na tolerância 99,99%/100,01% e rejeita 400 se absorvedor ficar negativo',
    async () => {
      loginAsBruno();

      // 1) Soma 99,99% em exp-aluguel (R$ 1.700,00) -> parcelas devem fechar exatamente 1700,00
      const under = await proposeSplit(HOUSE_JABUTICABA_ID, 'exp-aluguel', {
        splitMode: 'PERCENTAGE',
        splits: [
          { userId: MOCK_MORADOR_ID, amountOrPercentage: 66.66 },
          { userId: 'user-carla', amountOrPercentage: 33.33 },
        ],
      });
      const underSumCents = under.splits.reduce(
        (acc, s) => acc + toCents(s.proposedAmountDue ?? 0),
        0,
      );
      expect(underSumCents).toBe(toCents(1700));
      expect(
        under.splits.find((s) => s.userId === 'user-carla')?.proposedAmountDue,
      ).toBe(566.61);
      expect(
        under.splits.find((s) => s.userId === MOCK_MORADOR_ID)?.proposedAmountDue,
      ).toBe(1133.39);

      // 2) Soma 100,01% em exp-aluguel (R$ 1.700,00) -> absorvedor (pagador) fecha exatamente 1700,00
      const over = await proposeSplit(HOUSE_JABUTICABA_ID, 'exp-aluguel', {
        splitMode: 'PERCENTAGE',
        splits: [
          { userId: MOCK_MORADOR_ID, amountOrPercentage: 50 },
          { userId: 'user-carla', amountOrPercentage: 50.01 },
        ],
      });
      const overSumCents = over.splits.reduce(
        (acc, s) => acc + toCents(s.proposedAmountDue ?? 0),
        0,
      );
      expect(overSumCents).toBe(toCents(1700));
      expect(
        over.splits.find((s) => s.userId === 'user-carla')?.proposedAmountDue,
      ).toBe(850.17);
      expect(
        over.splits.find((s) => s.userId === MOCK_MORADOR_ID)?.proposedAmountDue,
      ).toBe(849.83);

      // 3) Soma 100,01% com fatia minúscula do absorvedor resultando em valor negativo -> 400
      let caughtError: unknown = null;
      try {
        await proposeSplit(HOUSE_JABUTICABA_ID, 'exp-aluguel', {
          splitMode: 'PERCENTAGE',
          splits: [
            { userId: MOCK_MORADOR_ID, amountOrPercentage: 0.004 },
            { userId: 'user-carla', amountOrPercentage: 100.006 },
          ],
        });
      } catch (error) {
        caughtError = error;
      }
      expect(caughtError).toBeInstanceOf(ApiError);
      expect((caughtError as ApiError).status).toBe(400);
    },
    15_000,
  );

  // -------------------------------------------------------------------------
  // Correção Nível 3 — Rodada 4
  // -------------------------------------------------------------------------

  it(
    'POST /propose-split PERCENTAGE preserva precisão decimal exata na tolerância e arredonda parcelas para baixo',
    async () => {
      loginAsBruno();

      const expectBadRequest = async (
        splits: Array<{ userId: string; amountOrPercentage: number }>,
      ) => {
        let caught: unknown = null;
        try {
          await proposeSplit(HOUSE_JABUTICABA_ID, 'exp-aluguel', {
            splitMode: 'PERCENTAGE',
            splits,
          });
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(ApiError);
        expect((caught as ApiError).status).toBe(400);
      };

      // Fora da tolerância ±0,01% além da 6ª casa decimal: deve rejeitar com 400 (igual ao BigDecimal da API)
      await expectBadRequest([
        { userId: MOCK_MORADOR_ID, amountOrPercentage: 50 },
        { userId: 'user-carla', amountOrPercentage: 50.0100004 },
      ]);
      await expectBadRequest([
        { userId: MOCK_MORADOR_ID, amountOrPercentage: 50 },
        { userId: 'user-carla', amountOrPercentage: 49.9899996 },
      ]);

      // Valores inválidos (NaN, Infinity, negativo): rejeitados com 400
      await expectBadRequest([
        { userId: MOCK_MORADOR_ID, amountOrPercentage: 100 },
        { userId: 'user-carla', amountOrPercentage: Number.NaN },
      ]);
      await expectBadRequest([
        { userId: MOCK_MORADOR_ID, amountOrPercentage: 100 },
        { userId: 'user-carla', amountOrPercentage: Number.POSITIVE_INFINITY },
      ]);
      await expectBadRequest([
        { userId: MOCK_MORADOR_ID, amountOrPercentage: 100.01 },
        { userId: 'user-carla', amountOrPercentage: -0.01 },
      ]);

      // Limites exatos 99,99% e 100,01% continuam aceitos, com RoundingMode.DOWN (849,677 -> 849,67)
      // e absorção da diferença no pagador fechando exatamente R$ 1.700,00
      const atLowerBound = await proposeSplit(
        HOUSE_JABUTICABA_ID,
        'exp-aluguel',
        {
          splitMode: 'PERCENTAGE',
          splits: [
            { userId: MOCK_MORADOR_ID, amountOrPercentage: 50.009 },
            { userId: 'user-carla', amountOrPercentage: 49.981 },
          ],
        },
      );
      expect(
        atLowerBound.splits.reduce(
          (acc, s) => acc + toCents(s.proposedAmountDue ?? 0),
          0,
        ),
      ).toBe(toCents(1700));
      expect(
        atLowerBound.splits.find((s) => s.userId === 'user-carla')
          ?.proposedAmountDue,
      ).toBe(849.67);
      expect(
        atLowerBound.splits.find((s) => s.userId === MOCK_MORADOR_ID)
          ?.proposedAmountDue,
      ).toBe(850.33);

      const atUpperBound = await proposeSplit(
        HOUSE_JABUTICABA_ID,
        'exp-aluguel',
        {
          splitMode: 'PERCENTAGE',
          splits: [
            { userId: MOCK_MORADOR_ID, amountOrPercentage: 50.029 },
            { userId: 'user-carla', amountOrPercentage: 49.981 },
          ],
        },
      );
      expect(
        atUpperBound.splits.reduce(
          (acc, s) => acc + toCents(s.proposedAmountDue ?? 0),
          0,
        ),
      ).toBe(toCents(1700));
      expect(
        atUpperBound.splits.find((s) => s.userId === 'user-carla')
          ?.proposedAmountDue,
      ).toBe(849.67);
      expect(
        atUpperBound.splits.find((s) => s.userId === MOCK_MORADOR_ID)
          ?.proposedAmountDue,
      ).toBe(850.33);
    },
    15_000,
  );

  // -------------------------------------------------------------------------
  // Correção Nível 3 — Rodada 5
  // -------------------------------------------------------------------------

  it(
    'POST /propose-split preserva lexema decimal exato do JSON bruto, aceita notação científica válida e rejeita tipos inválidos',
    async () => {
      loginAsBruno();
      const token = await refreshAccessToken();
      expect(token).toBeTruthy();

      const postRaw = (rawBody: string) =>
        fetch(
          `/api/houses/${HOUSE_JABUTICABA_ID}/expenses/exp-aluguel/propose-split`,
          {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: rawBody,
          },
        );

      // 1) Número longo além da precisão IEEE-754 (50 + 50.01000000000000001 > 100.01) -> 400
      const overLong = await postRaw(
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":50},{"userId":"user-carla","amountOrPercentage":50.01000000000000001}]}`,
      );
      expect(overLong.status).toBe(400);

      // Limite inferior com número longo além da precisão IEEE-754 (50 + 49.98999999999999999 < 99.99) -> 400
      const underLong = await postRaw(
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":50},{"userId":"user-carla","amountOrPercentage":49.98999999999999999}]}`,
      );
      expect(underLong.status).toBe(400);

      // AMOUNT também não pode arredondar número longo para fechar a soma
      const amountLong = await postRaw(
        `{"splitMode":"AMOUNT","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":850},{"userId":"user-carla","amountOrPercentage":850.0000000000000001}]}`,
      );
      expect(amountLong.status).toBe(400);

      // 2) Notação científica válida dentro da tolerância exata -> 200
      const sciLower = await postRaw(
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":5e1},{"userId":"user-carla","amountOrPercentage":49.99}]}`,
      );
      expect(sciLower.status).toBe(200);
      const sciLowerExpense = (await sciLower.json()) as Expense;
      expect(
        sciLowerExpense.splits.reduce(
          (acc, s) => acc + toCents(s.proposedAmountDue ?? 0),
          0,
        ),
      ).toBe(toCents(1700));
      expect(
        sciLowerExpense.splits.find((s) => s.userId === 'user-carla')
          ?.proposedAmountDue,
      ).toBe(849.83);
      expect(
        sciLowerExpense.splits.find((s) => s.userId === MOCK_MORADOR_ID)
          ?.proposedAmountDue,
      ).toBe(850.17);

      const sciExact = await postRaw(
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":1e-2},{"userId":"user-carla","amountOrPercentage":99.99}]}`,
      );
      expect(sciExact.status).toBe(200);
      const sciExactExpense = (await sciExact.json()) as Expense;
      expect(
        sciExactExpense.splits.find((s) => s.userId === MOCK_MORADOR_ID)
          ?.proposedAmountDue,
      ).toBe(0.17);
      expect(
        sciExactExpense.splits.find((s) => s.userId === 'user-carla')
          ?.proposedAmountDue,
      ).toBe(1699.83);

      // Notação científica fora da tolerância exata -> 400
      const sciOutOfTolerance = await postRaw(
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":1e2},{"userId":"user-carla","amountOrPercentage":1.0000000000000001e-2}]}`,
      );
      expect(sciOutOfTolerance.status).toBe(400);

      const sciBelowTolerance = await postRaw(
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":5e1},{"userId":"user-carla","amountOrPercentage":49.989}]}`,
      );
      expect(sciBelowTolerance.status).toBe(400);

      // 3) Tipos inválidos (string não numérica, null, objeto, negativo) -> 400
      const invalidPayloads = [
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":100},{"userId":"user-carla","amountOrPercentage":"abc"}]}`,
        `{"splitMode":"AMOUNT","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":1700},{"userId":"user-carla","amountOrPercentage":"abc"}]}`,
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":100},{"userId":"user-carla","amountOrPercentage":null}]}`,
        `{"splitMode":"AMOUNT","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":1700},{"userId":"user-carla","amountOrPercentage":null}]}`,
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":100},{"userId":"user-carla","amountOrPercentage":{}}]}`,
        `{"splitMode":"AMOUNT","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":1700},{"userId":"user-carla","amountOrPercentage":{}}]}`,
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":100.01},{"userId":"user-carla","amountOrPercentage":-0.01}]}`,
        `{"splitMode":"AMOUNT","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":1701},{"userId":"user-carla","amountOrPercentage":-1}]}`,
        `{"splitMode":"PERCENTAGE","splits":[{"userId":"${MOCK_MORADOR_ID}","amountOrPercentage":100},{"userId":"user-carla","amountOrPercentage":-1e-30}]}`,
        `{invalid json`,
      ];

      for (const payload of invalidPayloads) {
        const res = await postRaw(payload);
        expect(res.status).toBe(400);
      }
    },
    15_000,
  );

  it(
    'POST /propose-split rejeita userId duplicado com 400 e mensagem exata da API em AMOUNT e PERCENTAGE',
    async () => {
      loginAsBruno();

      const expectDuplicateError = async (
        splitMode: 'AMOUNT' | 'PERCENTAGE',
        splits: Array<{ userId: string; amountOrPercentage: number }>,
        duplicatedUserId: string,
      ) => {
        let caught: unknown = null;
        try {
          await proposeSplit(HOUSE_JABUTICABA_ID, 'exp-aluguel', {
            splitMode,
            splits,
          });
        } catch (error) {
          caught = error;
        }
        expect(caught).toBeInstanceOf(ApiError);
        const apiErr = caught as ApiError;
        expect(apiErr.status).toBe(400);
        expect(apiErr.code).toBe(
          `Duplicate userId in split proposal: ${duplicatedUserId}`,
        );
      };

      // AMOUNT: soma fecha 1700, mas repete o mesmo userId
      await expectDuplicateError(
        'AMOUNT',
        [
          { userId: MOCK_MORADOR_ID, amountOrPercentage: 850 },
          { userId: MOCK_MORADOR_ID, amountOrPercentage: 850 },
        ],
        MOCK_MORADOR_ID,
      );

      // PERCENTAGE: soma fecha 100%, mas repete o mesmo userId
      await expectDuplicateError(
        'PERCENTAGE',
        [
          { userId: 'user-carla', amountOrPercentage: 50 },
          { userId: 'user-carla', amountOrPercentage: 50 },
        ],
        'user-carla',
      );
    },
    15_000,
  );
});
