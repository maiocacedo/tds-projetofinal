import crypto from 'node:crypto';

export const API_BASE_URL = process.env.E2E_API_URL ?? 'http://localhost:8080';
export const E2E_ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'admin@e2e.local';
export const E2E_ADMIN_PASSWORD =
  process.env.E2E_ADMIN_PASSWORD ?? 'admin-e2e-pass';

export interface SeededUser {
  id: string;
  name: string;
  email: string;
  password: string;
  accessToken: string;
}

export interface SeededHouse {
  id: string;
  name: string;
}

export interface SeededMatchRequest {
  id: string;
  houseId: string;
  status: string;
}

export interface SeededChore {
  id: string;
  houseId: string;
  description: string;
  status: string;
}

export interface SeedProfilePayload {
  budget: number;
  hasPets: boolean;
  isSmoker: boolean;
  organizationLevel: number;
  visitorTolerance: number;
  hasFurniture?: boolean;
  profession?: string | null;
  bio?: string | null;
  allergies?: string | null;
}

export interface SeedHousePayload {
  name: string;
  address?: string;
  description?: string;
  basicRules?: string;
  rentAmount?: number;
  vacancies?: number;
  allowsPets?: boolean;
  allowsSmokers?: boolean;
  expectedOrganizationLevel?: number;
  visitorTolerance?: number;
  hasFurniture?: boolean;
  votingRule?: 'UNANIMITY' | 'MAJORITY';
  isAcceptingMatches?: boolean;
}

export interface SeedChorePayload {
  description: string;
  choreType: 'FIXED' | 'ROTATIONAL';
  assigneeId?: string;
  frequency: 'ONCE' | 'TWICE' | 'THRICE' | 'DAILY' | 'BIWEEKLY';
  rotationOrder?: string[];
  linkedToGroceries?: boolean;
}

function suffix(): string {
  return `${Date.now().toString(36)}-${crypto.randomUUID().slice(0, 8)}`;
}

export function uniqueEmail(prefix: string): string {
  return `${prefix}-${suffix()}@e2e.local`;
}

export function uniqueLabel(prefix: string): string {
  return `${prefix} ${suffix()}`;
}

async function apiJson<T>(
  path: string,
  options: {
    method?: string;
    token?: string;
    body?: unknown;
  } = {},
): Promise<T> {
  const headers: Record<string, string> = {
    Accept: 'application/json',
  };
  if (options.token) {
    headers.Authorization = `Bearer ${options.token}`;
  }
  let body: string | undefined;
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(options.body);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    method: options.method ?? 'GET',
    headers,
    body,
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `API ${options.method ?? 'GET'} ${path} failed (${response.status}): ${text}`,
    );
  }

  if (response.status === 204) {
    return undefined as T;
  }

  const text = await response.text();
  return (text ? JSON.parse(text) : undefined) as T;
}

export async function registerUser(
  name: string,
  email: string,
  password: string,
): Promise<{ id: string; name: string; email: string }> {
  return apiJson('/api/auth/register', {
    method: 'POST',
    body: { name, email, password },
  });
}

export async function getAccessToken(
  email: string,
  password: string,
): Promise<string> {
  const form = new URLSearchParams({
    grant_type: 'password',
    client_id: 'nosso-teto-web',
    username: email,
    password,
  });

  const response = await fetch(`${API_BASE_URL}/oauth/token`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/x-www-form-urlencoded',
      Accept: 'application/json',
    },
    body: form.toString(),
  });

  if (!response.ok) {
    const text = await response.text().catch(() => '');
    throw new Error(
      `POST /oauth/token failed for ${email} (${response.status}): ${text}`,
    );
  }

  const data = (await response.json()) as { access_token?: string };
  if (!data.access_token) {
    throw new Error(`POST /oauth/token returned no access_token for ${email}`);
  }
  return data.access_token;
}

export async function updateProfile(
  token: string,
  overrides: Partial<SeedProfilePayload> = {},
): Promise<void> {
  const payload: SeedProfilePayload = {
    budget: 1200,
    hasPets: false,
    isSmoker: false,
    organizationLevel: 4,
    visitorTolerance: 3,
    hasFurniture: false,
    profession: 'Estudante',
    bio: 'Perfil criado para teste E2E.',
    allergies: null,
    ...overrides,
  };

  await apiJson('/api/users/me/profile', {
    method: 'PUT',
    token,
    body: payload,
  });
}

export async function createAuthedUser(options: {
  name: string;
  emailPrefix?: string;
  password?: string;
  completeProfile?: boolean;
  profile?: Partial<SeedProfilePayload>;
}): Promise<SeededUser> {
  const email = uniqueEmail(options.emailPrefix ?? 'user');
  const password = options.password ?? 'SenhaE2E123';
  const created = await registerUser(options.name, email, password);
  const accessToken = await getAccessToken(email, password);

  if (options.completeProfile !== false) {
    await updateProfile(accessToken, options.profile);
  }

  return {
    id: created.id,
    name: created.name,
    email,
    password,
    accessToken,
  };
}

export async function createHouse(
  token: string,
  overrides: Partial<SeedHousePayload> = {},
): Promise<SeededHouse> {
  const payload: SeedHousePayload = {
    name: uniqueLabel('República E2E'),
    address: 'Rua das Acácias, 120 - Centro',
    description: 'Casa tranquila para estudantes, perto do campus.',
    basicRules: 'Silêncio após 22h e cozinha limpa.',
    rentAmount: 900,
    vacancies: 2,
    allowsPets: false,
    allowsSmokers: false,
    expectedOrganizationLevel: 4,
    visitorTolerance: 3,
    hasFurniture: true,
    votingRule: 'UNANIMITY',
    isAcceptingMatches: true,
    ...overrides,
  };

  const created = await apiJson<{ id: string; name: string }>('/api/houses', {
    method: 'POST',
    token,
    body: payload,
  });

  return { id: created.id, name: created.name };
}

export async function createMatchRequest(
  token: string,
  houseId: string,
): Promise<SeededMatchRequest> {
  return apiJson<SeededMatchRequest>('/api/matches/requests', {
    method: 'POST',
    token,
    body: { houseId },
  });
}

export async function voteOnMatchRequest(
  token: string,
  requestId: string,
  vote: 'APPROVE' | 'REJECT',
): Promise<void> {
  await apiJson(`/api/matches/requests/${encodeURIComponent(requestId)}/vote`, {
    method: 'POST',
    token,
    body: { vote },
  });
}

export async function acknowledgeWelcome(token: string): Promise<void> {
  await apiJson('/api/users/me/welcome-ack', {
    method: 'POST',
    token,
  });
}

export async function createChore(
  token: string,
  houseId: string,
  payload: SeedChorePayload,
): Promise<SeededChore> {
  return apiJson<SeededChore>(
    `/api/houses/${encodeURIComponent(houseId)}/chores`,
    {
      method: 'POST',
      token,
      body: payload,
    },
  );
}

export async function seedHouseWithTwoResidents(prefix: string): Promise<{
  house: SeededHouse;
  residentA: SeededUser;
  residentB: SeededUser;
}> {
  const residentA = await createAuthedUser({
    name: `Alice ${prefix}`,
    emailPrefix: `${prefix}-alice`,
  });
  const house = await createHouse(residentA.accessToken, {
    name: uniqueLabel(`República ${prefix.toUpperCase()}`),
    vacancies: 2,
    votingRule: 'UNANIMITY',
  });

  const residentB = await createAuthedUser({
    name: `Bruno ${prefix}`,
    emailPrefix: `${prefix}-bruno`,
  });
  const req = await createMatchRequest(residentB.accessToken, house.id);
  await voteOnMatchRequest(residentA.accessToken, req.id, 'APPROVE');
  await acknowledgeWelcome(residentB.accessToken);

  return { house, residentA, residentB };
}
