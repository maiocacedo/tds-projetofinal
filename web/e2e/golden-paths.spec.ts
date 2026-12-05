import { expect, test, type Page } from '@playwright/test';
import {
  E2E_ADMIN_EMAIL,
  E2E_ADMIN_PASSWORD,
  createAuthedUser,
  createChore,
  createHouse,
  createMatchRequest,
  seedHouseWithTwoResidents,
  uniqueEmail,
  uniqueLabel,
} from './helpers/apiSeed';

async function loginViaUi(page: Page, email: string, password: string) {
  await page.goto('/entrar');
  await expect(page.getByRole('heading', { name: 'Entrar' })).toBeVisible();
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Senha').fill(password);
  await page
    .locator('form')
    .getByRole('button', { name: 'Entrar', exact: true })
    .click();
}

async function logoutViaUi(page: Page) {
  await page.getByRole('button', { name: 'Abrir menu da conta' }).click();
  await page.getByRole('menuitem', { name: 'Sair' }).click();
  await expect(page).toHaveURL(/\/$/);
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript({
    content: "window.sessionStorage.setItem('nt:splash-shown', '1');",
  });
});

test.describe('Golden Paths — Nosso Teto (API real + H2)', () => {
  test('GP1: cadastro pela UI -> ficha completa -> Explorar -> pedir vaga numa casa', async ({
    page,
  }) => {
    const host = await createAuthedUser({
      name: 'Diego Anfitrião',
      emailPrefix: 'gp1-host',
    });
    const house = await createHouse(host.accessToken, {
      name: uniqueLabel('República Sol GP1'),
      rentAmount: 950,
      vacancies: 2,
      allowsPets: false,
      allowsSmokers: false,
      expectedOrganizationLevel: 4,
      visitorTolerance: 3,
    });

    const candidateEmail = uniqueEmail('gp1-candidata');
    await page.goto('/cadastro');
    await expect(
      page.getByRole('heading', { name: 'Criar conta' }),
    ).toBeVisible();

    await page.getByLabel('Nome').fill('Camila Candidata');
    await page.getByLabel('E-mail').fill(candidateEmail);
    await page.getByLabel('Senha').fill('SenhaSegura123');
    await page
      .locator('form')
      .getByRole('button', { name: 'Criar conta', exact: true })
      .click();

    await expect(page).toHaveURL(/\/onboarding$/);
    await expect(
      page.getByRole('heading', { name: 'Sua ficha de morador' }),
    ).toBeVisible();

    await page.getByLabel('Aluguel que cabe no bolso').fill('1200');
    await page
      .getByRole('radiogroup', { name: 'Organização' })
      .getByRole('radio', { name: '4', exact: true })
      .click();
    await page
      .getByRole('radiogroup', { name: 'Visitas' })
      .getByRole('radio', { name: '3', exact: true })
      .click();
    await page.getByLabel('Profissão').fill('Engenharia');

    await expect(
      page.getByText('Tudo certo para calcular sua compatibilidade.'),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Salvar e explorar casas' }).click();

    await expect(page).toHaveURL(/\/explorar$/);
    await expect(page.getByRole('heading', { name: 'Explorar' })).toBeVisible();

    await page.getByLabel('Buscar por nome ou endereço').fill(house.name);
    const houseLink = page.getByRole('link', { name: house.name });
    await expect(houseLink).toBeVisible();
    await houseLink.click();

    await expect(page).toHaveURL(new RegExp(`/casas/${house.id}$`));
    await page.getByRole('button', { name: 'Pedir vaga' }).click();

    await expect(
      page.getByRole('button', { name: 'Pedido enviado' }),
    ).toBeDisabled();
    await page.getByRole('link', { name: 'Acompanhar em Solicitações' }).click();

    await expect(page).toHaveURL(/\/solicitacoes$/);
    await expect(page.getByRole('link', { name: house.name })).toBeVisible();

    await page.reload();
    await expect(page.getByRole('link', { name: house.name })).toBeVisible();
  });

  test('GP2: morador vota na solicitação -> candidato aceito passa pelas boas-vindas -> vira morador', async ({
    page,
  }) => {
    const resident = await createAuthedUser({
      name: 'Lucas Morador',
      emailPrefix: 'gp2-resident',
    });
    const house = await createHouse(resident.accessToken, {
      name: uniqueLabel('República Arco GP2'),
      vacancies: 2,
      votingRule: 'UNANIMITY',
    });
    const candidate = await createAuthedUser({
      name: 'Marina Candidata',
      emailPrefix: 'gp2-candidate',
    });
    await createMatchRequest(candidate.accessToken, house.id);

    await loginViaUi(page, resident.email, resident.password);
    await expect(page).toHaveURL(/\/inicio$/);

    await page.goto('/casa/candidatos');
    await expect(
      page.getByRole('heading', { name: 'Candidatos' }),
    ).toBeVisible();

    const voteGroup = page.getByRole('group', {
      name: `Seu voto sobre ${candidate.name}`,
    });
    await expect(voteGroup).toBeVisible();
    await voteGroup.getByRole('button', { name: 'Aprovar' }).click();

    await expect(page.getByText('Voto registrado.')).toBeVisible();
    await expect(page.getByText('Nenhum pedido de vaga agora')).toBeVisible();

    await logoutViaUi(page);

    await loginViaUi(page, candidate.email, candidate.password);
    await expect(page).toHaveURL(/\/bem-vindo$/);
    await expect(
      page.getByRole('heading', { name: `Boas-vindas à ${house.name}!` }),
    ).toBeVisible();
    await expect(page.getByText('Seu pedido foi aceito')).toBeVisible();

    await page.getByRole('button', { name: 'Ir para a casa' }).click();
    await expect(page).toHaveURL(/\/inicio$/);
    await expect(page.getByText(house.name).first()).toBeVisible();

    const mainNav = page.getByRole('navigation', {
      name: 'Navegação principal',
    });
    await expect(mainNav.getByRole('link', { name: 'Contas' })).toBeVisible();
    await expect(mainNav.getByRole('link', { name: 'Tarefas' })).toBeVisible();
    await expect(mainNav.getByRole('link', { name: 'Mercado' })).toBeVisible();

    await page.reload();
    await expect(page).toHaveURL(/\/inicio$/);
  });

  test('GP3: lançar despesa -> outro morador marca Paguei -> credor confirma Recebi', async ({
    page,
  }) => {
    const { residentA, residentB } = await seedHouseWithTwoResidents('gp3');
    const expenseTitle = uniqueLabel('Internet Fibra GP3');

    await loginViaUi(page, residentA.email, residentA.password);
    await expect(page).toHaveURL(/\/inicio$/);

    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Contas' })
      .click();
    await expect(page).toHaveURL(/\/contas$/);

    await page.getByRole('link', { name: 'Nova despesa' }).first().click();
    await expect(page).toHaveURL(/\/contas\/nova$/);

    await page.getByLabel('Título da despesa').fill(expenseTitle);
    await page.getByLabel('Valor total (R$)').fill('120,00');
    await page.getByRole('button', { name: 'Lançar despesa' }).click();

    await expect(page).toHaveURL(/\/contas\/[^/]+$/);
    await expect(
      page.getByRole('heading', { name: expenseTitle }),
    ).toBeVisible();
    await expect(page.getByText('Em aberto')).toBeVisible();

    await logoutViaUi(page);

    await loginViaUi(page, residentB.email, residentB.password);
    await expect(page).toHaveURL(/\/inicio$/);

    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Contas' })
      .click();
    await expect(page).toHaveURL(/\/contas$/);

    await page.getByRole('link', { name: expenseTitle }).first().click();
    await expect(
      page.getByRole('heading', { name: expenseTitle }),
    ).toBeVisible();

    await page.getByRole('button', { name: 'Paguei' }).click();
    await expect(page.getByText('Aguardando confirmação')).toBeVisible();

    await logoutViaUi(page);

    await loginViaUi(page, residentA.email, residentA.password);
    await expect(page).toHaveURL(/\/inicio$/);

    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Contas' })
      .click();
    await page.getByRole('link', { name: expenseTitle }).first().click();

    await expect(
      page.getByRole('heading', { name: expenseTitle }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Recebi', exact: true }).click();

    await expect(
      page.getByText(`Recebimento de ${residentB.name} confirmado!`),
    ).toBeVisible();

    const debtorRow = page
      .locator('li')
      .filter({ hasText: residentB.name })
      .first();
    await expect(debtorRow.getByText('Pago e confirmado')).toBeVisible();

    await page.reload();
    await expect(
      page
        .locator('li')
        .filter({ hasText: residentB.name })
        .first()
        .getByText('Pago e confirmado'),
    ).toBeVisible();
  });

  test('GP4: morador marca tarefa como feita (risco desenhado) -> outro morador reabre', async ({
    page,
  }) => {
    const { house, residentA, residentB } =
      await seedHouseWithTwoResidents('gp4');
    const choreTitle = uniqueLabel('Lavar louça GP4');

    await createChore(residentA.accessToken, house.id, {
      description: choreTitle,
      choreType: 'FIXED',
      assigneeId: residentA.id,
      frequency: 'ONCE',
    });

    await loginViaUi(page, residentA.email, residentA.password);
    await expect(page).toHaveURL(/\/inicio$/);

    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Tarefas' })
      .click();
    await expect(page).toHaveURL(/\/tarefas$/);

    const choreCard = page.getByRole('article', { name: choreTitle });
    await expect(choreCard).toBeVisible();
    await expect(choreCard.getByText('A fazer')).toBeVisible();

    await choreCard.locator('label').click();

    await expect(choreCard.getByText('Feita')).toBeVisible();
    await expect(choreCard.locator('[data-checked="true"]')).toBeVisible();
    await expect(choreCard.locator('.nt-strike-done')).toHaveText(choreTitle);

    await page.reload();
    await expect(
      page.getByRole('article', { name: choreTitle }).getByText('Feita'),
    ).toBeVisible();

    await logoutViaUi(page);

    await loginViaUi(page, residentB.email, residentB.password);
    await expect(page).toHaveURL(/\/inicio$/);

    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Tarefas' })
      .click();
    await expect(page).toHaveURL(/\/tarefas$/);

    const otherCard = page.getByRole('article', { name: choreTitle });
    await expect(otherCard.getByText('Feita')).toBeVisible();
    await otherCard.getByRole('button', { name: 'Reabrir' }).click();

    const dialog = page.getByRole('dialog', { name: 'Reabrir tarefa?' });
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Reabrir' }).click();

    await expect(otherCard.getByText('Atrasada')).toBeVisible();
    await expect(otherCard.getByText('Reaberta por você')).toBeVisible();

    await page.reload();
    const reloadedCard = page.getByRole('article', { name: choreTitle });
    await expect(reloadedCard.getByText('Atrasada')).toBeVisible();
    await expect(reloadedCard.getByText('Reaberta por você')).toBeVisible();
  });

  test('GP5: Mercado — adicionar item -> outro morador marca comprado (+5) -> desfaz', async ({
    page,
  }) => {
    const { residentA, residentB } = await seedHouseWithTwoResidents('gp5');
    const itemName = uniqueLabel('Café torrado GP5');

    await loginViaUi(page, residentA.email, residentA.password);
    await expect(page).toHaveURL(/\/inicio$/);

    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Mercado' })
      .click();
    await expect(page).toHaveURL(/\/mercado$/);

    await page.getByLabel('Adicionar item').fill(itemName);
    await page.getByRole('button', { name: 'Adicionar' }).click();

    const missingSection = page.getByRole('region', { name: 'Falta comprar' });
    await expect(missingSection.getByText(itemName)).toBeVisible();

    await logoutViaUi(page);

    await loginViaUi(page, residentB.email, residentB.password);
    await expect(page).toHaveURL(/\/inicio$/);

    await page
      .getByRole('navigation', { name: 'Navegação principal' })
      .getByRole('link', { name: 'Mercado' })
      .click();
    await expect(page).toHaveURL(/\/mercado$/);

    const itemCard = page
      .getByRole('region', { name: 'Falta comprar' })
      .locator('article')
      .filter({ hasText: itemName });
    await expect(itemCard).toBeVisible();

    await itemCard.locator('label').click();

    await expect(
      page.getByRole('status').filter({ hasText: '+5 pontos' }),
    ).toBeVisible();

    const purchasedSection = page.getByRole('region', {
      name: 'Comprados nos últimos 7 dias',
    });
    const purchasedCard = purchasedSection
      .locator('article')
      .filter({ hasText: itemName });
    await expect(purchasedCard).toBeVisible();

    await purchasedCard.getByRole('button', { name: 'Desfazer' }).click();

    await expect(
      page.getByText('Compra desfeita. O item voltou para a lista.'),
    ).toBeVisible();
    await expect(
      page.getByRole('region', { name: 'Falta comprar' }).getByText(itemName),
    ).toBeVisible();

    await page.reload();
    await expect(
      page.getByRole('region', { name: 'Falta comprar' }).getByText(itemName),
    ).toBeVisible();
  });

  test('GP6: admin remove ROLE_MANAGE_GROCERIES -> aba Mercado some e /mercado exibe Sem acesso', async ({
    page,
  }) => {
    const { residentA } = await seedHouseWithTwoResidents('gp6');

    await loginViaUi(page, E2E_ADMIN_EMAIL, E2E_ADMIN_PASSWORD);
    await expect(page).toHaveURL(/\/admin\/usuarios$/);
    await expect(
      page.getByRole('heading', { name: 'Administração de usuários' }),
    ).toBeVisible();

    await page
      .getByLabel('Buscar por nome, e-mail ou casa')
      .fill(residentA.email);
    await page
      .getByRole('button', { name: `Editar permissões de ${residentA.name}` })
      .first()
      .click();

    const groceriesSwitch = page.getByRole('switch', {
      name: 'Lista de mercado',
    });
    await expect(groceriesSwitch).toHaveAttribute('aria-checked', 'true');
    await groceriesSwitch.click();
    await expect(groceriesSwitch).toHaveAttribute('aria-checked', 'false');

    await page.getByRole('button', { name: 'Salvar alterações' }).click();

    const confirmDialog = page.getByRole('dialog', {
      name: 'Confirmar alterações de permissões',
    });
    await expect(confirmDialog).toBeVisible();
    await expect(confirmDialog.getByText('Tira')).toBeVisible();
    await expect(confirmDialog.getByText('Lista de mercado')).toBeVisible();
    await confirmDialog
      .getByRole('button', { name: 'Confirmar e salvar' })
      .click();

    await expect(
      page.getByText(`Permissões de ${residentA.name} atualizadas.`),
    ).toBeVisible();

    await logoutViaUi(page);

    await loginViaUi(page, residentA.email, residentA.password);
    await expect(page).toHaveURL(/\/inicio$/);

    const mainNav = page.getByRole('navigation', {
      name: 'Navegação principal',
    });
    await expect(mainNav.getByRole('link', { name: 'Início' })).toBeVisible();
    await expect(mainNav.getByRole('link', { name: 'Contas' })).toBeVisible();
    await expect(mainNav.getByRole('link', { name: 'Mercado' })).toHaveCount(0);

    await page.goto('/mercado');
    await expect(
      page.getByRole('heading', { name: 'Sem acesso' }),
    ).toBeVisible();
    await expect(
      page.getByText('Sua conta não tem permissão para abrir esta página.'),
    ).toBeVisible();
  });
});
