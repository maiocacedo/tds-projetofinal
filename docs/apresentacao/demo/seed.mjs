import assert from 'node:assert/strict';

const scenarios = new Map([
  ['video3', 'http://127.0.0.1:8080'],
  ['video2-match', 'http://127.0.0.1:18080'],
  ['video2-despesa', 'http://127.0.0.1:18080'],
]);
const scenario = process.argv[2];
if (process.argv.length !== 3 || !scenarios.has(scenario)) {
  console.error('Uso: node docs/apresentacao/demo/seed.mjs video3|video2-match|video2-despesa');
  process.exit(2);
}

const baseUrl = scenarios.get(scenario);
const password = 'NossoTetoDemo2026!';
const profile = {
  budget: 1200, hasPets: false, isSmoker: false, organizationLevel: 4,
  visitorTolerance: 3, hasFurniture: false, profession: 'Estudante',
  bio: 'Perfil fictício da demonstração.', allergies: null,
};

async function request(path, { method = 'GET', token, body, expected = 200 } = {}) {
  const headers = new Headers({ Accept: 'application/json' });
  if (token) headers.set('Authorization', 'Bearer ' + token);
  let data = body;
  if (body !== undefined && !(body instanceof URLSearchParams)) {
    headers.set('Content-Type', 'application/json');
    data = JSON.stringify(body);
  }
  let response;
  try {
    response = await fetch(new URL(path, baseUrl), {
      method, headers, body: data, redirect: 'error', signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new Error(`${method} ${path}: conexão indisponível em ${baseUrl}.`);
  }
  if (response.status !== expected) {
    throw new Error(`${method} ${path}: HTTP ${response.status}, esperado ${expected}.`);
  }
  if (response.status === 204) return;
  const text = await response.text();
  return text ? JSON.parse(text) : undefined;
}

async function registerAndProfile(name, email = name.toLowerCase() + '@demo.local') {
  const { id } = await request('/api/auth/register', {
    method: 'POST', body: { name, email, password }, expected: 201,
  });
  const { access_token: token } = await request('/oauth/token', {
    method: 'POST', body: new URLSearchParams({
      grant_type: 'password', client_id: 'nosso-teto-web', username: email, password,
    }),
  });
  await request('/api/users/me/profile', { method: 'PUT', token, body: profile });
  return { id, name, email, token };
}

async function checkResidence(user, house, welcome) {
  const me = await request('/api/users/me', { token: user.token });
  assert.equal(me.houseId, house.id, 'Casa de ' + user.name);
  assert.equal(me.pendingWelcome, welcome, 'Boas-vindas de ' + user.name);
}

async function createHouse(owner, name, options = {}) {
  const { id } = await request('/api/houses', {
    method: 'POST', token: owner.token, expected: 201,
    body: {
      name, address: 'Alameda Fictícia, 10', description: 'Casa de estudantes perto da biblioteca.',
      basicRules: 'Silêncio após as 22h.', rentAmount: 780, vacancies: 2,
      allowsPets: false, allowsSmokers: false, expectedOrganizationLevel: 4,
      visitorTolerance: 3, hasFurniture: true, votingRule: 'UNANIMITY',
      isAcceptingMatches: true, ...options,
    },
  });
  const house = { id, name };
  await checkResidence(owner, house, false);
  return house;
}

async function joinHouse(user, house, votingMembers) {
  const match = await request('/api/matches/requests', {
    method: 'POST', token: user.token, body: { houseId: house.id }, expected: 201,
  });
  assert.equal(match.status, 'PENDING');
  let result;
  for (const member of votingMembers) {
    result = await request('/api/matches/requests/' + match.id + '/vote', {
      method: 'POST', token: member.token, body: { vote: 'APPROVE' },
    });
  }
  assert.equal(result.status, 'ACCEPTED');
  await checkResidence(user, house, true);
  await request('/api/users/me/welcome-ack', { method: 'POST', token: user.token, expected: 204 });
  await checkResidence(user, house, false);
}

function tomorrowInSaoPaulo() {
  const local = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const date = new Date(local + 'T12:00:00Z');
  date.setUTCDate(date.getUTCDate() + 1);
  return date.toISOString().slice(0, 10);
}

async function main(scenario) {
  const bruno = await registerAndProfile('Bruno');
  const luiza = await registerAndProfile('Luiza');
  const users = [bruno, luiza];
  const houses = [];
  const fixtures = {};

  if (scenario === 'video2-despesa') {
    const house = await createHouse(bruno, 'Jabuticaba Financeiro');
    houses.push(house);
    await joinHouse(luiza, house, [bruno]);
    const expense = await request('/api/houses/' + house.id + '/expenses', {
      method: 'POST', token: bruno.token, expected: 201,
      body: { title: 'Internet — debug', totalAmount: 100.01, paidById: bruno.id, dueDate: tomorrowInSaoPaulo() },
    });
    assert.equal(expense.splitType, 'EQUAL');
    assert.equal(expense.splits.length, 2);
    fixtures.expense = { id: expense.id, title: expense.title, dueDate: expense.dueDate };
  } else if (scenario === 'video2-match') {
    const marina = await registerAndProfile('Marina');
    users.push(marina);
    const origin = await createHouse(luiza, 'Casa Ipê Debug');
    await joinHouse(marina, origin, [luiza]);
    const destination = await createHouse(bruno, 'Jabuticaba Debug', { vacancies: 1 });
    houses.push(origin, destination);
  } else {
    const tiago = await registerAndProfile('Tiago');
    const rafael = await registerAndProfile('Rafael');
    users.push(tiago, rafael);
    const ipe = await createHouse(luiza, 'Casa Ipê');
    const house = await createHouse(bruno, 'República Jabuticaba', {
      address: 'Rua Fictícia do Pomar, 20', description: 'Casa com quintal e cozinha compartilhada.',
      basicRules: 'Revezamento da cozinha aos domingos.', rentAmount: 950,
      vacancies: 4, votingRule: 'MAJORITY',
    });
    await joinHouse(tiago, house, [bruno]);
    const pitanga = await createHouse(rafael, 'República Pitanga', {
      address: 'Praça Fictícia, 30', description: 'Casa aberta a visitas e animais.',
      basicRules: 'Combine as visitas com a casa.', rentAmount: 1150, allowsPets: true, visitorTolerance: 5,
    });
    houses.push(ipe, house, pitanga);
    const base = '/api/houses/' + house.id;
    fixtures.chores = [];
    for (const [description, frequency, owner] of [
      ['Limpar a cozinha', 'ONCE', bruno], ['Separar a reciclagem', 'BIWEEKLY', tiago],
    ]) {
      const chore = await request(base + '/chores', {
        method: 'POST', token: bruno.token, expected: 201,
        body: { description, choreType: 'ROTATIONAL', frequency, assigneeId: owner.id,
          rotationOrder: [bruno.id, tiago.id], linkedToGroceries: false },
      });
      assert.equal(chore.currentAssigneeId, owner.id);
      assert.equal(chore.completionsThisCycle, 0);
      fixtures.chores.push({ id: chore.id, description, assigneeId: owner.id });
    }
    const grocery = await request(base + '/groceries', {
      method: 'POST', token: bruno.token, expected: 201, body: { itemName: 'Detergente', quantity: 1 },
    });
    assert.equal(grocery.assigneeId, null);
    fixtures.grocery = { id: grocery.id, itemName: grocery.itemName };
  }
  return { scenario, users: users.map(({ id, name, email }) => ({ id, name, email })), houses, ...fixtures };
}

try {
  console.log(JSON.stringify(await main(scenario), null, 2));
} catch (error) {
  console.error(error.message);
  console.error('Confira a instância H2 de demonstração. Para recomeçar, encerre o processo da API e suba um H2 novo.');
  process.exitCode = 1;
}
