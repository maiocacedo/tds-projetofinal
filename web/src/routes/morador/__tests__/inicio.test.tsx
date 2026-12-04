import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { reopenChore } from '../../../api/chores';
import {
  dashboardDateOffset,
  getDueDateDiffDays,
  type DashboardResponse,
} from '../../../api/dashboard';
import { createQueryClient } from '../../../api/queryClient';
import { queryKeys } from '../../../api/queryKeys';
import { refreshAccessToken } from '../../../auth/apiClient';
import {
  HOUSE_JABUTICABA_ID,
  MOCK_MORADOR_ID,
  seedSession,
} from '../../../mocks/db';
import { resetChoresMocks } from '../../../mocks/handlers/chores';
import { resetExpensesMocks } from '../../../mocks/handlers/expenses';
import { resetGroceriesMocks } from '../../../mocks/handlers/groceries';
import { resetHouseManagementMocks } from '../../../mocks/handlers/houseManagement';
import { server } from '../../../mocks/server';
import { setPrefersReducedMotion } from '../../../test/motion';
import { renderWithProviders } from '../../../test/renderWithProviders';

function makeEmptyDashboard(
  patch: Partial<DashboardResponse> = {},
): DashboardResponse {
  return {
    houseId: HOUSE_JABUTICABA_ID,
    houseName: 'República Jabuticaba',
    totalPendingAmountForUser: 0,
    pendingSplitsForUser: [],
    houseChores: [],
    delayedChores: [],
    points: {
      mineThisMonth: 60,
      houseThisMonth: 180,
    },
    pendingGroceries: [],
    pendingMatchRequestsCount: 0,
    ...patch,
  };
}

describe('Início (Dashboard do morador)', { timeout: 20_000 }, () => {
  beforeEach(() => {
    resetExpensesMocks();
    resetGroceriesMocks();
    resetChoresMocks();
    resetHouseManagementMocks();
    seedSession({}, MOCK_MORADOR_ID);
  });

  afterEach(() => {
    resetExpensesMocks();
    resetGroceriesMocks();
    resetChoresMocks();
    resetHouseManagementMocks();
  });

  it('carrega dados reais dos handlers MSW (alertas, dívidas, Pra você esta semana, pontos sem ranking, Tarefas da casa e mercado)', async () => {
    renderWithProviders(undefined, { route: '/inicio' });

    const deveSection = await screen.findByRole(
      'region',
      { name: /você deve à casa/i },
      { timeout: 5000 },
    );
    expect(deveSection).toHaveTextContent(/100,00/);
    expect(
      within(deveSection).getByRole('link', { name: /gás/i }),
    ).toHaveAttribute('href', '/contas/exp-gas');
    expect(
      within(deveSection).getByRole('link', { name: /ver minhas contas/i }),
    ).toHaveAttribute('href', '/contas');

    // Alerta de conta vencendo (Gás vence em 3 dias no seed de expenses.ts)
    const dueStatus = screen
      .getAllByRole('status')
      .find((el) => /gás/i.test(el.textContent ?? ''));
    expect(dueStatus).toBeDefined();
    expect(dueStatus!).toHaveTextContent(/vence em 3 dias/i);
    expect(
      within(dueStatus!).getByRole('button', { name: 'Paguei' }),
    ).toBeInTheDocument();

    // Banner de candidatos aguardando voto (2 pendentes no seed de houseManagement.ts)
    const candidatosLink = screen.getByRole('link', {
      name: /2 candidatos esperam seu voto/i,
    });
    expect(candidatosLink).toHaveAttribute('href', '/casa/candidatos');

    // "Pra você esta semana": tarefas do usuário (checklist interativo) + compras assumidas
    const praVoceSection = screen.getByRole('region', {
      name: /pra você esta semana/i,
    });
    const loucaCheckbox = within(praVoceSection).getByRole('checkbox', {
      name: /lavar a louça/i,
    });
    expect(loucaCheckbox).not.toBeChecked();

    const lixoCheckbox = within(praVoceSection).getByRole('checkbox', {
      name: /tirar o lixo/i,
    });
    expect(lixoCheckbox).not.toBeChecked();
    expect(praVoceSection).toHaveTextContent(/2 de 3/i);

    const plantasCheckbox = within(praVoceSection).getByRole('checkbox', {
      name: /regar as plantas/i,
    });
    expect(plantasCheckbox).toBeChecked();

    const ovosCheckbox = within(praVoceSection).getByRole('checkbox', {
      name: /ovos \(dúzia\)/i,
    });
    expect(ovosCheckbox).not.toBeChecked();
    expect(praVoceSection).toHaveTextContent(/mercado · você assumiu/i);

    // Não mostra tarefas nem compras de outros moradores em "Pra você esta semana"
    expect(praVoceSection).not.toHaveTextContent(/varrer a sala/i);
    expect(praVoceSection).not.toHaveTextContent(/limpar o banheiro/i);
    expect(praVoceSection).not.toHaveTextContent(/detergente/i);

    // Pontos do mês + total da casa sem ranking
    const pontosSection = screen.getByRole('region', {
      name: /pontos do mês|seus pontos/i,
    });
    expect(pontosSection).toHaveTextContent('35');
    expect(pontosSection).toHaveTextContent('110');
    expect(pontosSection).not.toHaveTextContent(/ranking|pódio|1º/i);

    // Seção desktop "Tarefas da casa"
    const tarefasCasaSection = screen.getByRole('region', {
      name: /tarefas da casa/i,
    });
    expect(tarefasCasaSection).toHaveTextContent(/limpar o banheiro/i);
    expect(tarefasCasaSection).toHaveTextContent(/carla mendes/i);
    expect(tarefasCasaSection).toHaveTextContent(/varrer a sala/i);
    expect(tarefasCasaSection).toHaveTextContent(/lavar a louça/i);
    expect(
      within(tarefasCasaSection).getByRole('link', { name: /ver tarefas/i }),
    ).toHaveAttribute('href', '/tarefas');

    // "Faltando no mercado" (apenas itens não comprados)
    const mercadoSection = screen.getByRole('region', {
      name: /faltando no mercado/i,
    });
    expect(mercadoSection).toHaveTextContent(/detergente/i);
    expect(mercadoSection).toHaveTextContent(/papel higiênico 12 rolos/i);
    expect(mercadoSection).toHaveTextContent(/ovos \(dúzia\)/i);
    expect(mercadoSection).toHaveTextContent(/café 500 g/i);
    expect(mercadoSection).not.toHaveTextContent(/arroz 5 kg/i);
    expect(mercadoSection).toHaveTextContent(/você vai comprar/i);
    expect(mercadoSection).toHaveTextContent(/carla mendes vai comprar/i);
    expect(
      within(mercadoSection).getAllByRole('button', { name: 'Eu compro' }),
    ).toHaveLength(2);
  });

  it('paga conta pelo alerta "Paguei" no MSW real, atualiza dívida e soma +10 pontos no refetch', async () => {
    const user = userEvent.setup({ delay: null });
    const queryClient = createQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    renderWithProviders(undefined, { route: '/inicio', queryClient });

    const deveSection = await screen.findByRole(
      'region',
      { name: /você deve à casa/i },
      { timeout: 5000 },
    );
    expect(deveSection).toHaveTextContent(/100,00/);

    const dueStatus = screen
      .getAllByRole('status')
      .find((el) => /gás/i.test(el.textContent ?? ''));
    expect(dueStatus).toBeDefined();

    await user.click(within(dueStatus!).getByRole('button', { name: 'Paguei' }));

    expect(
      await screen.findByText(/pagamento registrado/i),
    ).toBeInTheDocument();

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.dashboard(HOUSE_JABUTICABA_ID),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.expenses(HOUSE_JABUTICABA_ID),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.expenseSummary(HOUSE_JABUTICABA_ID),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.points,
    });

    await waitFor(() => {
      expect(deveSection).toHaveTextContent(/0,00/);
      expect(deveSection).toHaveTextContent(/tudo em dia/i);
    });
    expect(
      screen
        .queryAllByRole('status')
        .find((el) => /gás/i.test(el.textContent ?? '')),
    ).toBeUndefined();

    const pontosSection = screen.getByRole('region', {
      name: /pontos do mês|seus pontos/i,
    });
    expect(pontosSection).toHaveTextContent('45');
    expect(pontosSection).toHaveTextContent('120');
  });

  it('assume item livre com "Eu compro" no MSW real e exibe o item em "Pra você esta semana"', async () => {
    const user = userEvent.setup({ delay: null });
    const queryClient = createQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    renderWithProviders(undefined, { route: '/inicio', queryClient });

    const mercadoSection = await screen.findByRole(
      'region',
      { name: /faltando no mercado/i },
      { timeout: 5000 },
    );
    const detergenteRow = within(mercadoSection)
      .getByText(/detergente/i)
      .closest('li');
    expect(detergenteRow).not.toBeNull();

    await user.click(
      within(detergenteRow!).getByRole('button', { name: 'Eu compro' }),
    );

    expect(
      await screen.findByText(/você assumiu o item/i),
    ).toBeInTheDocument();

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.dashboard(HOUSE_JABUTICABA_ID),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.groceries(HOUSE_JABUTICABA_ID),
    });

    const praVoceSection = screen.getByRole('region', {
      name: /pra você esta semana/i,
    });
    await waitFor(() => {
      expect(
        within(praVoceSection).getByRole('checkbox', { name: /detergente/i }),
      ).toBeInTheDocument();
    });
    expect(
      within(mercadoSection).getAllByRole('button', { name: 'Eu compro' }),
    ).toHaveLength(1);
  });

  it('conclui tarefa no checklist em "Pra você esta semana" no MSW real e reflete em "Tarefas da casa"', async () => {
    setPrefersReducedMotion(true);
    const user = userEvent.setup({ delay: null });
    const queryClient = createQueryClient();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    renderWithProviders(undefined, { route: '/inicio', queryClient });

    const praVoceSection = await screen.findByRole(
      'region',
      { name: /pra você esta semana/i },
      { timeout: 5000 },
    );
    const loucaCheckbox = within(praVoceSection).getByRole('checkbox', {
      name: /lavar a louça/i,
    });
    expect(loucaCheckbox).not.toBeChecked();

    await user.click(loucaCheckbox);

    await waitFor(() => {
      expect(
        within(praVoceSection).getByRole('checkbox', {
          name: /lavar a louça/i,
        }),
      ).toBeChecked();
    });

    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.dashboard(HOUSE_JABUTICABA_ID),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.chores(HOUSE_JABUTICABA_ID),
    });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: queryKeys.points,
    });

    const tarefasCasaSection = screen.getByRole('region', {
      name: /tarefas da casa/i,
    });
    const loucaHouseRow = within(tarefasCasaSection)
      .getByText(/lavar a louça/i)
      .closest('li');
    expect(loucaHouseRow).not.toBeNull();
    expect(loucaHouseRow!).toHaveTextContent(/feita/i);
  });

  it('marca compra assumida no checklist em "Pra você esta semana" no MSW real e soma +5 pontos', async () => {
    setPrefersReducedMotion(true);
    const user = userEvent.setup({ delay: null });

    renderWithProviders(undefined, { route: '/inicio' });

    const praVoceSection = await screen.findByRole(
      'region',
      { name: /pra você esta semana/i },
      { timeout: 5000 },
    );
    const ovosCheckbox = within(praVoceSection).getByRole('checkbox', {
      name: /ovos \(dúzia\)/i,
    });

    await user.click(ovosCheckbox);

    expect(await screen.findByText(/\+5 pontos/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(
        within(praVoceSection).queryByRole('checkbox', {
          name: /ovos \(dúzia\)/i,
        }),
      ).toBeNull();
    });

    const pontosSection = screen.getByRole('region', {
      name: /pontos do mês|seus pontos/i,
    });
    expect(pontosSection).toHaveTextContent('40');
    expect(pontosSection).toHaveTextContent('115');

    // Desfazer via toast estorna a compra e os +5 pontos no MSW real
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));

    await waitFor(() => {
      expect(
        within(praVoceSection).getByRole('checkbox', {
          name: /ovos \(dúzia\)/i,
        }),
      ).toBeInTheDocument();
    });
    expect(pontosSection).toHaveTextContent('35');
    expect(pontosSection).toHaveTextContent('110');
  });

  it('exibe alerta role="alert" para tarefa atrasada no MSW real após reabertura', async () => {
    // Reabre uma tarefa concluída de Carla via endpoint real de chores.ts
    await refreshAccessToken();
    await reopenChore(HOUSE_JABUTICABA_ID, 'chore-banheiro');

    renderWithProviders(undefined, { route: '/inicio' });

    await screen.findByRole(
      'region',
      { name: /você deve à casa/i },
      { timeout: 5000 },
    );

    const delayedAlert = screen
      .getAllByRole('alert')
      .find((el) => /limpar o banheiro/i.test(el.textContent ?? ''));
    expect(delayedAlert).toBeDefined();
    expect(delayedAlert!).toHaveTextContent(/carla mendes/i);
    expect(
      within(delayedAlert!).getByRole('link', { name: /tarefas/i }),
    ).toHaveAttribute('href', '/tarefas');

    const tarefasCasaSection = screen.getByRole('region', {
      name: /tarefas da casa/i,
    });
    const banheiroRow = within(tarefasCasaSection)
      .getByText(/limpar o banheiro/i)
      .closest('li');
    expect(banheiroRow).not.toBeNull();
    expect(banheiroRow!).toHaveTextContent(/atrasada/i);
  });

  it('interpreta dueDate YYYY-MM-DD como data local sem erro de fuso (-03:00)', async () => {
    server.use(
      http.get('/api/houses/:houseId/dashboard', () =>
        HttpResponse.json(
          makeEmptyDashboard({
            totalPendingAmountForUser: 90,
            pendingSplitsForUser: [
              {
                id: 'split-hoje',
                expenseId: 'exp-hoje',
                userId: MOCK_MORADOR_ID,
                amountDue: 50,
                isPaid: false,
                dueDate: dashboardDateOffset(0),
                expenseTitle: 'Água',
              },
              {
                id: 'split-ontem',
                expenseId: 'exp-ontem',
                userId: MOCK_MORADOR_ID,
                amountDue: 40,
                isPaid: false,
                dueDate: dashboardDateOffset(-2),
                expenseTitle: 'Gás',
              },
            ],
          }),
        ),
      ),
    );

    renderWithProviders(undefined, { route: '/inicio' });

    await screen.findByRole(
      'region',
      { name: /você deve à casa/i },
      { timeout: 5000 },
    );

    const todayAlert = screen
      .getAllByRole('status')
      .find((el) => /água/i.test(el.textContent ?? ''));
    const overdueAlert = screen
      .getAllByRole('alert')
      .find((el) => /gás/i.test(el.textContent ?? ''));

    expect(todayAlert).toBeDefined();
    expect(todayAlert!).toHaveTextContent(/vence hoje/i);
    expect(overdueAlert).toBeDefined();
    expect(overdueAlert!).toHaveTextContent(/atrasada/i);
  });

  it('só considera vencida a conta quando o dia em São Paulo termina', () => {
    expect(
      getDueDateDiffDays('2026-11-27', new Date('2026-11-28T02:59:59Z')),
    ).toBe(0);
    expect(
      getDueDateDiffDays('2026-11-27', new Date('2026-11-28T03:00:00Z')),
    ).toBe(-1);
  });

  it('mostra estados vazios amigáveis quando está tudo em dia', async () => {
    server.use(
      http.get('/api/houses/:houseId/dashboard', () =>
        HttpResponse.json(makeEmptyDashboard()),
      ),
    );

    renderWithProviders(undefined, { route: '/inicio' });

    const deveSection = await screen.findByRole(
      'region',
      { name: /você deve à casa/i },
      { timeout: 5000 },
    );
    expect(screen.queryByRole('alert')).toBeNull();
    expect(deveSection).toHaveTextContent(/0,00/);
    expect(deveSection).toHaveTextContent(/tudo em dia/i);

    const praVoceSection = screen.getByRole('region', {
      name: /pra você esta semana/i,
    });
    expect(praVoceSection).toHaveTextContent(/nenhuma tarefa ou compra/i);

    const tarefasCasaSection = screen.getByRole('region', {
      name: /tarefas da casa/i,
    });
    expect(tarefasCasaSection).toHaveTextContent(/sem tarefas/i);

    const mercadoSection = screen.getByRole('region', {
      name: /faltando no mercado/i,
    });
    expect(mercadoSection).toHaveTextContent(/nada faltando/i);
  });

  it('permite tentar de novo quando ocorre erro ao carregar o dashboard', async () => {
    const user = userEvent.setup({ delay: null });
    let shouldFail = true;

    server.use(
      http.get('/api/houses/:houseId/dashboard', () => {
        if (shouldFail) {
          return HttpResponse.json(
            { error: 'server_error' },
            { status: 500 },
          );
        }
        return HttpResponse.json(makeEmptyDashboard());
      }),
    );

    renderWithProviders(undefined, { route: '/inicio' });

    const retryBtn = await screen.findByRole(
      'button',
      { name: /tentar de novo/i },
      { timeout: 5000 },
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();

    shouldFail = false;
    await user.click(retryBtn);

    expect(
      await screen.findByRole('region', { name: /você deve à casa/i }),
    ).toBeInTheDocument();
  });
});
