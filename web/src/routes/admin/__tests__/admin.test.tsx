import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it } from 'vitest';
import { getPermissionLabel } from '../../../api/admin';
import { translateApiError } from '../../../api/errors';
import { adminErrors } from '../../../api/errors/admin';
import { PERMISSIONS } from '../../../api/me';
import {
  MOCK_ADMIN_ID,
  MOCK_CANDIDATO_ID,
  MOCK_MORADOR_ID,
  seedSession,
} from '../../../mocks/db';
import { resetAdminMocks } from '../../../mocks/handlers/admin';
import { server } from '../../../mocks/server';
import { renderWithProviders } from '../../../test/renderWithProviders';

describe('AdminUsuariosPage (/admin/usuarios)', { timeout: 20_000 }, () => {
  afterEach(() => {
    resetAdminMocks();
  });

  it('traduz exatamente as 3 chaves estáticas de B11 em adminErrors sem duplicar core.ts', () => {
    expect(Object.keys(adminErrors).sort()).toEqual([
      'An administrator cannot remove their own ROLE_ADMIN_USERS',
      'Permission names must not be null or blank',
      'permissions is required',
    ]);
    expect(translateApiError('permissions is required')).toBe(
      adminErrors['permissions is required'],
    );
    expect(translateApiError('Permission names must not be null or blank')).toBe(
      adminErrors['Permission names must not be null or blank'],
    );
    expect(
      translateApiError('An administrator cannot remove their own ROLE_ADMIN_USERS'),
    ).toBe(adminErrors['An administrator cannot remove their own ROLE_ADMIN_USERS']);
    expect(adminErrors).not.toHaveProperty('Insufficient permission');
  });

  it('lista usuários na TanStack Table com barra visual de 9 segmentos', async () => {
    seedSession({}, MOCK_ADMIN_ID);
    renderWithProviders(undefined, { route: '/admin/usuarios' });

    const table = await screen.findByRole(
      'table',
      { name: /usuários/i },
      { timeout: 5000 },
    );
    const rows = within(table).getAllByRole('row');
    // 1 cabeçalho + 6 usuários (3 de db.ts + 3 do seed de admin)
    expect(rows.length).toBe(7);

    // Barra de 9 segmentos por usuário com rótulo acessível N de 9
    expect(
      within(table).getByRole('img', { name: '9 de 9 permissões ativas' }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole('img', { name: '5 de 9 permissões ativas' }),
    ).toBeInTheDocument();
    expect(
      within(table).getByRole('img', { name: '2 de 9 permissões ativas' }),
    ).toBeInTheDocument();
    expect(
      within(table).getAllByRole('img', { name: '8 de 9 permissões ativas' }),
    ).toHaveLength(3);

    // Visualização mobile também exibe os cards limpos
    const cards = screen.getByTestId('admin-users-cards');
    expect(within(cards).getByText('Bruno Lima')).toBeInTheDocument();
    expect(within(cards).getByText('Carla Mendes')).toBeInTheDocument();
  });

  it('filtra por busca (nome, e-mail ou casa), por segmento e ordena na TanStack Table', async () => {
    const user = userEvent.setup({ delay: null });
    seedSession({}, MOCK_ADMIN_ID);
    renderWithProviders(undefined, { route: '/admin/usuarios' });

    const table = await screen.findByRole(
      'table',
      { name: /usuários/i },
      { timeout: 5000 },
    );

    // Busca por casa
    const searchInput = screen.getByRole('searchbox', { name: /buscar/i });
    await user.type(searchInput, 'Jabuticaba');
    expect(within(table).getByText('Bruno Lima')).toBeInTheDocument();
    expect(within(table).getByText('Carla Mendes')).toBeInTheDocument();
    expect(within(table).queryByText('Ana Souza')).toBeNull();
    expect(within(table).queryByText('Diego Ramos')).toBeNull();

    // Limpa busca e busca por e-mail
    await user.clear(searchInput);
    await user.type(searchInput, 'lucas@nossoteto');
    expect(within(table).getByText('Lucas Ferreira')).toBeInTheDocument();
    expect(within(table).queryByText('Bruno Lima')).toBeNull();

    // Limpa busca e aplica filtros segmentados
    await user.clear(searchInput);
    await user.click(screen.getByRole('radio', { name: 'Admins' }));
    expect(within(table).getByText('Admin do Sistema')).toBeInTheDocument();
    expect(within(table).queryByText('Bruno Lima')).toBeNull();

    await user.click(screen.getByRole('radio', { name: 'Sem casa' }));
    expect(within(table).getByText('Ana Souza')).toBeInTheDocument();
    expect(within(table).getByText('Lucas Ferreira')).toBeInTheDocument();
    expect(within(table).queryByText('Bruno Lima')).toBeNull();

    await user.click(screen.getByRole('radio', { name: 'Moradores' }));
    expect(within(table).getByText('Bruno Lima')).toBeInTheDocument();
    expect(within(table).getByText('Carla Mendes')).toBeInTheDocument();
    expect(within(table).getByText('Diego Ramos')).toBeInTheDocument();
    expect(within(table).queryByText('Ana Souza')).toBeNull();

    await user.click(screen.getByRole('radio', { name: 'Todos' }));

    // Ordenação por permissões na TanStack Table
    const sortPermissionsBtn = within(table).getByRole('button', { name: /^permissões$/i });
    // Alvo de toque ≥ 44px (min-h-11) nos botões de ordenação
    for (const header of within(table).getAllByRole('columnheader')) {
      const sortBtn = within(header).queryByRole('button');
      if (sortBtn) {
        expect(sortBtn).toHaveClass('min-h-11');
        expect(sortBtn).not.toHaveClass('min-h-9');
      }
    }
    await user.click(sortPermissionsBtn);
    const bodyRowsAsc = within(table).getAllByRole('row').slice(1);
    expect(bodyRowsAsc[0]).toHaveTextContent('Lucas Ferreira'); // 2 de 9

    await user.click(sortPermissionsBtn);
    const bodyRowsDesc = within(table).getAllByRole('row').slice(1);
    expect(bodyRowsDesc[0]).toHaveTextContent('Admin do Sistema'); // 9 de 9

    // Ordenação por Pessoa
    const sortNameBtn = within(table).getByRole('button', { name: /^pessoa$/i });
    await user.click(sortNameBtn);
    const bodyRowsNameAsc = within(table).getAllByRole('row').slice(1);
    expect(bodyRowsNameAsc[0]).toHaveTextContent('Admin do Sistema');

    // Estado vazio quando busca não encontra resultados + Limpar filtros
    await user.type(searchInput, 'nao-existe-ninguem');
    expect(screen.getByText(/nenhuma pessoa encontrada/i)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /limpar filtros/i }));
    expect(await screen.findByRole('table', { name: /usuários/i })).toBeInTheDocument();
  });

  it('permite abrir PermissionEditorPanel pelo card mobile', async () => {
    const user = userEvent.setup({ delay: null });
    seedSession({}, MOCK_ADMIN_ID);
    renderWithProviders(undefined, { route: '/admin/usuarios' });

    await screen.findByRole('table', { name: /usuários/i }, { timeout: 5000 });
    const cards = screen.getByTestId('admin-users-cards');
    await user.click(
      within(cards).getByRole('button', { name: /editar permissões de diego ramos/i }),
    );
    expect(await screen.findByRole('dialog', { name: /diego ramos/i })).toBeInTheDocument();
  });

  it('abre PermissionEditorPanel, aplica atalhos e exige diálogo Tira/Dá com aviso de 15 min ao salvar', async () => {
    const user = userEvent.setup({ delay: null });
    seedSession({}, MOCK_ADMIN_ID);
    renderWithProviders(undefined, { route: '/admin/usuarios' });

    const table = await screen.findByRole(
      'table',
      { name: /usuários/i },
      { timeout: 5000 },
    );
    await user.click(
      within(table).getByRole('button', { name: /editar permissões de carla mendes/i }),
    );

    const panel = await screen.findByRole('dialog', { name: /carla mendes/i });

    // Atalho Admin do sistema marca todas as 9 permissões
    await user.click(within(panel).getByRole('button', { name: /admin do sistema/i }));
    const switchesAfterAdmin = within(panel).getAllByRole('switch');
    expect(switchesAfterAdmin).toHaveLength(9);
    for (const sw of switchesAfterAdmin) {
      expect(sw).toHaveAttribute('aria-checked', 'true');
    }

    // Atalho Morador padrão marca 8 e desmarca ROLE_ADMIN_USERS
    await user.click(within(panel).getByRole('button', { name: /morador padrão/i }));
    const adminSwitch = within(panel).getByRole('switch', { name: /administrar usuários/i });
    expect(adminSwitch).toHaveAttribute('aria-checked', 'false');

    // Remove também Lista de mercado e Despesas para testar Tira e Dá juntos
    await user.click(within(panel).getByRole('switch', { name: /lista de mercado/i }));
    await user.click(within(panel).getByRole('switch', { name: /despesas/i }));

    // Salva -> abre diálogo de confirmação Tira/Dá + aviso de revogação em até 15 min
    await user.click(within(panel).getByRole('button', { name: /salvar/i }));

    const dialog = await screen.findByRole('dialog', { name: /confirmar/i });
    expect(within(dialog).getByText(/^dá$/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/gerenciar casa/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/pedidos e votos de vaga/i)).toBeInTheDocument();

    expect(within(dialog).getByText(/^tira$/i)).toBeInTheDocument();
    expect(within(dialog).getByText(/despesas/i)).toBeInTheDocument();

    expect(
      within(dialog).getByText(/sessão encerrada em até 15 minutos/i),
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/refresh tokens/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /confirmar/i }));

    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(await screen.findByRole('status')).toHaveTextContent(/carla mendes/i);

    // Barra na tabela reflete o novo total (6 de 9)
    await waitFor(() => {
      const updatedRow = within(table).getByText('Carla Mendes').closest('tr');
      expect(updatedRow).not.toBeNull();
      expect(
        within(updatedRow!).getByRole('img', { name: '6 de 9 permissões ativas' }),
      ).toBeInTheDocument();
    });
  });

  it('trava a própria ROLE_ADMIN_USERS no switch e no atalho Morador padrão', async () => {
    const user = userEvent.setup({ delay: null });
    seedSession({}, MOCK_ADMIN_ID);
    renderWithProviders(undefined, { route: '/admin/usuarios' });

    const table = await screen.findByRole(
      'table',
      { name: /usuários/i },
      { timeout: 5000 },
    );
    await user.click(
      within(table).getByRole('button', { name: /editar permissões de admin do sistema/i }),
    );

    const panel = await screen.findByRole('dialog', { name: /admin do sistema/i });
    const adminSwitch = within(panel).getByRole('switch', { name: /administrar usuários/i });
    expect(adminSwitch).toBeDisabled();
    expect(adminSwitch).toHaveAttribute('aria-checked', 'true');
    expect(adminSwitch).toHaveAccessibleDescription(/não pode remover a própria permissão/i);

    // Atalho "Morador padrão" NUNCA desmarca ROLE_ADMIN_USERS do próprio admin
    await user.click(within(panel).getByRole('button', { name: /morador padrão/i }));
    expect(adminSwitch).toHaveAttribute('aria-checked', 'true');
    expect(adminSwitch).toBeDisabled();

    // Também garante que editar outro usuário NÃO trava a chave
    await user.click(within(panel).getByRole('button', { name: 'Fechar' }));
    await user.click(
      within(table).getByRole('button', { name: /editar permissões de bruno lima/i }),
    );
    const brunoPanel = await screen.findByRole('dialog', { name: /bruno lima/i });
    const brunoAdminSwitch = within(brunoPanel).getByRole('switch', {
      name: /administrar usuários/i,
    });
    expect(brunoAdminSwitch).toBeEnabled();
  });

  it('mantém o diálogo aberto e exibe erro traduzido se a API rejeitar o salvamento', async () => {
    const user = userEvent.setup({ delay: null });
    seedSession({}, MOCK_ADMIN_ID);
    server.use(
      http.put(`/api/admin/users/${MOCK_CANDIDATO_ID}/permissions`, () =>
        HttpResponse.json(
          { error: 'An administrator cannot remove their own ROLE_ADMIN_USERS' },
          { status: 400 },
        ),
      ),
    );

    renderWithProviders(undefined, { route: '/admin/usuarios' });
    const table = await screen.findByRole(
      'table',
      { name: /usuários/i },
      { timeout: 5000 },
    );
    await user.click(
      within(table).getByRole('button', { name: /editar permissões de ana souza/i }),
    );

    const panel = await screen.findByRole('dialog', { name: /ana souza/i });
    await user.click(within(panel).getByRole('switch', { name: /lista de mercado/i }));
    await user.click(within(panel).getByRole('button', { name: /salvar/i }));

    const dialog = await screen.findByRole('dialog', { name: /confirmar/i });
    await user.click(within(dialog).getByRole('button', { name: /confirmar/i }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      adminErrors['An administrator cannot remove their own ROLE_ADMIN_USERS'],
    );
    expect(screen.getByRole('dialog', { name: /confirmar/i })).toBeInTheDocument();
  });

  it('atualiza a sessão própria com refreshMe ao salvar outra permissão do próprio admin', async () => {
    const user = userEvent.setup({ delay: null });
    seedSession({}, MOCK_ADMIN_ID);

    let meCalls = 0;
    const onRequestStart = ({ request }: { request: Request }) => {
      if (new URL(request.url).pathname === '/api/users/me') {
        meCalls += 1;
      }
    };
    server.events.on('request:start', onRequestStart);

    try {
      renderWithProviders(undefined, { route: '/admin/usuarios' });
      const table = await screen.findByRole(
        'table',
        { name: /usuários/i },
        { timeout: 5000 },
      );
      const initialMeCalls = meCalls;

      await user.click(
        within(table).getByRole('button', { name: /editar permissões de admin do sistema/i }),
      );

      const panel = await screen.findByRole('dialog', { name: /admin do sistema/i });
      await user.click(within(panel).getByRole('switch', { name: /lista de mercado/i }));
      await user.click(within(panel).getByRole('button', { name: /salvar/i }));

      const dialog = await screen.findByRole('dialog', { name: /confirmar/i });
      await user.click(within(dialog).getByRole('button', { name: /confirmar/i }));

      await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
      await waitFor(() => expect(meCalls).toBeGreaterThan(initialMeCalls));

      const adminRow = within(table).getByText('Admin do Sistema').closest('tr');
      expect(adminRow).not.toBeNull();
      expect(
        within(adminRow!).getByRole('img', { name: '8 de 9 permissões ativas' }),
      ).toBeInTheDocument();
    } finally {
      server.events.removeListener('request:start', onRequestStart);
    }
  });

  it('bloqueia usuário sem ROLE_ADMIN_USERS com NoAccessPage', async () => {
    seedSession({ permissions: [PERMISSIONS.MANAGE_PROFILE] }, MOCK_MORADOR_ID);
    renderWithProviders(undefined, { route: '/admin/usuarios' });
    expect(
      await screen.findByRole(
        'heading',
        { level: 1, name: /sem acesso/i },
        { timeout: 5000 },
      ),
    ).toBeInTheDocument();
  });

  it('getPermissionLabel não retorna propriedades herdadas de Object.prototype', () => {
    expect(getPermissionLabel(PERMISSIONS.ADMIN_USERS)).toBe('Administrar usuários');
    expect(getPermissionLabel('ROLE_DESCONHECIDA')).toBe('ROLE_DESCONHECIDA');
    expect(getPermissionLabel('constructor')).toBe('constructor');
    expect(getPermissionLabel('toString')).toBe('toString');
    expect(getPermissionLabel('__proto__')).toBe('__proto__');
  });

  it('input de busca em AdminUsuariosPage aplica anel de foco acessível', async () => {
    seedSession({}, MOCK_ADMIN_ID);
    renderWithProviders(undefined, { route: '/admin/usuarios' });
    await screen.findByRole('table', { name: /usuários/i }, { timeout: 5000 });
    const searchInput = screen.getByRole('searchbox', { name: /buscar/i });
    expect(searchInput).toHaveClass('focus:ring-2');
    expect(searchInput).toHaveClass('focus:ring-tomate/20');
  });
});
