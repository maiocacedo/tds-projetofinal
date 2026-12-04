import { http, HttpResponse, type HttpHandler } from 'msw';
import {
  dashboardChoreSchema,
  type DashboardChore,
  type DashboardDelayedChore,
  type DashboardResponse,
  type DashboardSplit,
} from '../../api/dashboard';
import { fromCents, toCents } from '../../api/expenses';
import { PERMISSIONS } from '../../api/me';
import { db, findMockUser, type MockUser } from '../db';
import { getMockChoresForHouse } from './chores';
import { getMockExpensesForHouse } from './expenses';
import { getMockPendingGroceriesForHouse } from './groceries';
import { houseManagementMock } from './houseManagement';

const OTHER_MEMBER_MONTHLY_BASELINE_POINTS = 75;

function authenticateDashboard(request: Request): MockUser | Response {
  const auth = request.headers.get('Authorization');
  const user = findMockUser(db.session.userId);
  if (
    !db.session.accessToken ||
    auth !== `Bearer ${db.session.accessToken}` ||
    !user
  ) {
    return HttpResponse.json({ error: 'Authentication required' }, { status: 401 });
  }
  if (!user.permissions.includes(PERMISSIONS.VIEW_DASHBOARD)) {
    return HttpResponse.json({ error: 'Insufficient permission' }, { status: 403 });
  }
  return user;
}

/**
 * Monta dinamicamente o `DashboardResponse` espelhando `DashboardService.java`:
 * lê o estado vivo de despesas, tarefas, mercado, pontos e solicitações de match.
 */
function buildDynamicDashboard(user: MockUser, houseId: string): DashboardResponse | Response {
  const house = db.houses.find((item) => item.id === houseId);
  if (!house) {
    return HttpResponse.json({ error: `House not found: ${houseId}` }, { status: 404 });
  }
  if (user.houseId !== houseId) {
    return HttpResponse.json(
      { error: 'User does not belong to this house' },
      { status: 403 },
    );
  }

  // 1. Parcelas pendentes do morador ordenadas por dueDate asc
  const expenses = getMockExpensesForHouse(houseId).sort((a, b) =>
    a.dueDate.localeCompare(b.dueDate),
  );
  const pendingSplitsForUser: DashboardSplit[] = [];
  let totalPendingCents = 0;

  for (const expense of expenses) {
    const split = expense.splits.find((s) => s.userId === user.id);
    if (split && !split.isPaid && split.amountDue > 0) {
      pendingSplitsForUser.push({
        id: split.id,
        userId: split.userId,
        amountDue: split.amountDue,
        proposedAmountDue: split.proposedAmountDue,
        isPaid: split.isPaid,
        userName: split.userName,
        paidAt: split.paidAt,
        receivedConfirmedAt: split.receivedConfirmedAt,
        expenseId: expense.id,
        dueDate: expense.dueDate,
        expenseTitle: expense.title,
      });
      totalPendingCents += toCents(split.amountDue);
    }
  }

  // 2. Tarefas da casa e resumo das atrasadas
  const rawChores = getMockChoresForHouse(houseId);
  const houseChores: DashboardChore[] = [];
  for (const raw of rawChores) {
    const parsed = dashboardChoreSchema.safeParse(raw);
    if (parsed.success) {
      houseChores.push(parsed.data);
    }
  }

  const delayedChores: DashboardDelayedChore[] = houseChores
    .filter((chore) => chore.status === 'DELAYED')
    .map((chore) => ({
      id: chore.id,
      description: chore.description,
      assigneeName: chore.effectiveAssigneeName ?? chore.currentAssigneeName ?? null,
    }));

  // 3. Pontos do mês (usuário + total da casa sem ranking)
  const mineThisMonth = user.points?.thisMonth ?? 0;
  const dbHouseMembers = db.users.filter((u) => u.houseId === houseId);
  const dbMemberIds = new Set(dbHouseMembers.map((u) => u.id));
  const dbPointsSum = dbHouseMembers.reduce(
    (sum, member) => sum + (member.points?.thisMonth ?? 0),
    0,
  );
  const otherMembersCount = house.members.filter(
    (member) => !dbMemberIds.has(member.id),
  ).length;
  const houseThisMonth =
    dbPointsSum + otherMembersCount * OTHER_MEMBER_MONTHLY_BASELINE_POINTS;

  // 4. Itens não comprados no mercado
  const pendingGroceries = getMockPendingGroceriesForHouse(houseId);

  // 5. Solicitações pendentes de entrada na casa
  const pendingMatchRequestsCount = houseManagementMock.matches.filter(
    (match) => match.houseId === houseId && match.status === 'PENDING',
  ).length;

  return {
    houseId: house.id,
    houseName: house.name,
    totalPendingAmountForUser: fromCents(totalPendingCents),
    pendingSplitsForUser,
    houseChores,
    delayedChores,
    points: {
      mineThisMonth,
      houseThisMonth,
    },
    pendingGroceries,
    pendingMatchRequestsCount,
  };
}

export const handlers: HttpHandler[] = [
  http.get('/api/houses/:houseId/dashboard', ({ request, params }) => {
    const user = authenticateDashboard(request);
    if (user instanceof Response) return user;

    const houseId = String(params.houseId);
    const result = buildDynamicDashboard(user, houseId);
    if (result instanceof Response) return result;

    return HttpResponse.json(result);
  }),
];
