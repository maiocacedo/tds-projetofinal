import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactElement } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { setPrefersReducedMotion } from '../../../test/motion';
import { PHONE_AUTO_ADVANCE_MS } from '../InteractivePhoneDemo';
import { LandingPage } from '../LandingPage';
import { SobrePage } from '../SobrePage';

const TAB_NAMES = ['Início', 'Contas', 'Tarefas', 'Mercado', 'Casa'];

/** Setas, check, estrela, multiplicação, casinha e emojis usados como ícone. */
const ICON_LIKE_CHARS = /[←-⇿⌂✓-✘✨×★☆\u{1F300}-\u{1FAFF}]/u;

function renderPage(ui: ReactElement, initialEntries: string[] = ['/']) {
  return render(<MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>);
}

async function withMockedScrollTo(run: (scrollTo: ReturnType<typeof vi.fn>) => Promise<void>) {
  const original = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTo');
  const scrollTo = vi.fn();
  Object.defineProperty(Element.prototype, 'scrollTo', {
    configurable: true,
    writable: true,
    value: scrollTo,
  });
  try {
    await run(scrollTo);
  } finally {
    if (original) Object.defineProperty(Element.prototype, 'scrollTo', original);
    else delete (Element.prototype as unknown as Record<string, unknown>).scrollTo;
  }
}

function setupUser() {
  return userEvent.setup({ delay: null });
}

/**
 * Só o `setInterval` do celular é falso: o `setTimeout(0)` interno do Testing
 * Library continua real, senão o `user.click` nunca resolve.
 */
function fakeIntervalTimers() {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
}

function setupFakeTimerUser() {
  fakeIntervalTimers();
  return userEvent.setup({ delay: null });
}

function advance(ms: number) {
  act(() => {
    vi.advanceTimersByTime(ms);
  });
}

function getPhone() {
  const demo = screen.getByRole('region', { name: /demonstração do app/i });
  const tablist = within(demo).getByRole('tablist', { name: /telas do app/i });
  return { demo, tablist, tabs: within(tablist).getAllByRole('tab') };
}

function selectedTabName(tablist: HTMLElement): string | null {
  const selected = within(tablist)
    .getAllByRole('tab')
    .filter((tab) => tab.getAttribute('aria-selected') === 'true');
  expect(selected).toHaveLength(1);
  return selected[0]?.textContent ?? null;
}

function scoreOf(live: HTMLElement): number {
  const match = /(\d+)%/.exec(live.textContent ?? '');
  expect(match).not.toBeNull();
  return Number(match?.[1]);
}

describe('Público: landing e Sobre', { timeout: 20_000 }, () => {
  describe('Landing (/)', () => {
    it('tem um único h1 com o nome do produto e CTA de cadastro no topo, no hero e no fim', () => {
      renderPage(<LandingPage />);

      const h1 = screen.getByRole('heading', { level: 1 });
      expect(h1).toHaveAccessibleName(/nosso teto/i);
      // Só um heading pode carregar o nome (smoke test e guards dependem disso).
      expect(screen.getAllByRole('heading', { name: /nosso teto/i })).toHaveLength(1);

      const header = screen.getByRole('banner');
      expect(within(header).getByRole('link', { name: 'Criar conta' })).toHaveAttribute(
        'href',
        '/cadastro',
      );
      expect(within(header).getByRole('link', { name: 'Entrar' })).toHaveAttribute(
        'href',
        '/entrar',
      );
      const sobreLink = within(header).getByRole('link', { name: 'Sobre' });
      expect(sobreLink).toHaveAttribute('href', '/sobre');
      expect(sobreLink).not.toHaveAttribute('aria-current', 'page');
      // O logo nunca é heading.
      expect(within(header).queryByRole('heading')).toBeNull();

      const hero = screen.getByRole('region', { name: /morar junto/i });
      expect(within(hero).getByRole('link', { name: /criar conta grátis/i })).toHaveAttribute(
        'href',
        '/cadastro',
      );
      expect(within(hero).getByRole('link', { name: /já tenho conta/i })).toHaveAttribute(
        'href',
        '/entrar',
      );

      const final = screen.getByRole('region', { name: /quanto você combina/i });
      const finalCta = within(final).getByRole('link', { name: /criar conta grátis/i });
      expect(finalCta).toHaveAttribute('href', '/cadastro');
      expect(
        hero.compareDocumentPosition(final) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(document.body.textContent ?? '').not.toMatch(ICON_LIKE_CHARS);
    });

    it('mantém a ordem das seções do protótipo e nenhuma seção extra', () => {
      renderPage(<LandingPage />);

      const titles = screen
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent);
      expect(titles).toEqual([
        'Antes de entrar, você já sabe se combina.',
        'Segunda chega a conta. Quarta, a louça. Domingo, ninguém briga.',
        'Do perfil à chave, em quatro passos.',
        'E se…',
        'Quanto você combina com a sua próxima casa?',
      ]);
      expect(screen.queryByRole('heading', { name: /racha justo|rodízio de tarefas/i })).toBeNull();
    });

    it('alterna fundos: superfície com âncora, branco, tinta com texto claro e tomate', () => {
      renderPage(<LandingPage />);

      const match = screen.getByRole('region', { name: /antes de entrar/i });
      expect(match).toHaveClass('bg-superficie');
      expect(match).toHaveAttribute('id', 'como-funciona');

      const week = screen.getByRole('region', { name: /segunda chega a conta/i });
      expect(week).not.toHaveClass('bg-superficie');
      expect(week).not.toHaveClass('bg-tinta');

      const steps = screen.getByRole('region', { name: /do perfil à chave/i });
      expect(steps).toHaveClass('bg-tinta');
      expect(steps).toHaveClass('text-fundo');
      // Número em círculo tomate com texto branco (4,94:1); nunca tomate sobre tinta (3,5:1).
      expect(steps.querySelector('.text-tomate')).toBeNull();
    });

    it('os 4 passos têm conectores de linha do tempo (horizontal md+, vertical celular) e anel tinta nos círculos', () => {
      renderPage(<LandingPage />);

      const steps = screen.getByRole('region', { name: /do perfil à chave/i });
      const decorative = Array.from(steps.querySelectorAll('[aria-hidden="true"]'));
      const horizontalLine = decorative.find(
        (el) => el.classList.contains('hidden') && el.classList.contains('md:block'),
      );
      const verticalLine = decorative.find((el) => el.classList.contains('md:hidden'));
      expect(horizontalLine).toBeDefined();
      expect(verticalLine).toBeDefined();

      const items = within(steps).getAllByRole('listitem');
      expect(items).toHaveLength(4);
      items.forEach((item, index) => {
        const badge = within(item).getByText(String(index + 1));
        expect(badge).toHaveAttribute('aria-hidden', 'true');
        expect(badge).toHaveClass('bg-tomate', 'text-fundo', 'ring-[6px]', 'ring-tinta');
      });
    });

    it('a semana rola na horizontal só quando há overflow: região focável com rótulo e dica no celular', () => {
      const original = {
        scrollWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollWidth'),
        clientWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'clientWidth'),
      };
      try {
        const { unmount } = renderPage(<LandingPage />);
        // Sem overflow (desktop em grade): nada focável.
        expect(screen.queryByRole('region', { name: 'Semana da república' })).toBeNull();
        unmount();

        Object.defineProperty(HTMLElement.prototype, 'scrollWidth', {
          configurable: true,
          get: () => 1100,
        });
        Object.defineProperty(HTMLElement.prototype, 'clientWidth', {
          configurable: true,
          get: () => 360,
        });
        renderPage(<LandingPage />);

        const scroller = screen.getByRole('region', { name: 'Semana da república' });
        expect(scroller).toHaveAttribute('tabindex', '0');
        expect(scroller.className).toMatch(/overflow-x-auto/);
        expect(scroller).toHaveClass(
          'snap-x',
          'snap-mandatory',
          'scroll-px-5',
          'md:scroll-px-8',
          'xl:snap-none',
          'xl:overflow-visible',
        );
        expect(scroller).not.toHaveClass('md:overflow-visible');
        const list = within(scroller).getByRole('list');
        expect(list).toBeInTheDocument();
        expect(list).not.toHaveClass('snap-x');
        expect(list).toHaveClass('xl:grid-cols-7');
        expect(list).not.toHaveClass('md:grid-cols-7');
        const days = within(list).getAllByRole('listitem');
        expect(days).toHaveLength(7);
        expect(days[0]).toHaveClass('w-[150px]', 'snap-start', 'xl:w-auto', 'xl:min-h-[300px]');
        expect(days[0]).not.toHaveClass('md:w-auto');
        expect(screen.getByText('Deslize para ver a semana toda.')).toHaveClass('xl:hidden');
      } finally {
        for (const [key, descriptor] of Object.entries(original)) {
          if (descriptor) Object.defineProperty(HTMLElement.prototype, key, descriptor);
          else delete (HTMLElement.prototype as unknown as Record<string, unknown>)[key];
        }
      }
    });

    it('no bloco final o "Criar conta grátis" vem depois do simulador, sem duplicar', () => {
      renderPage(<LandingPage />);

      const final = screen.getByRole('region', { name: /quanto você combina/i });
      const simulator = within(final).getByRole('status', { name: /resultado da simulação/i });
      const ctas = within(final).getAllByRole('link', { name: /criar conta grátis/i });
      expect(ctas).toHaveLength(1);
      expect(ctas[0]).toHaveAttribute('href', '/cadastro');
      expect(
        simulator.compareDocumentPosition(ctas[0] as HTMLElement) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
    });

    it('celular de 5 abas troca sozinho, pausa ao tocar e retoma pelo botão', async () => {
      const user = setupFakeTimerUser();
      renderPage(<LandingPage />);

      const { demo, tablist, tabs } = getPhone();
      expect(tabs.map((tab) => tab.textContent)).toEqual(TAB_NAMES);
      expect(selectedTabName(tablist)).toBe('Início');
      expect(within(demo).getByRole('tabpanel')).toHaveAccessibleName('Início');

      advance(PHONE_AUTO_ADVANCE_MS);
      expect(selectedTabName(tablist)).toBe('Contas');
      expect(within(demo).getByRole('tabpanel')).toHaveAccessibleName('Contas');

      await user.click(within(tablist).getByRole('tab', { name: 'Mercado' }));
      expect(selectedTabName(tablist)).toBe('Mercado');
      const resume = within(demo).getByRole('button', { name: 'Retomar apresentação' });

      advance(PHONE_AUTO_ADVANCE_MS * 3);
      expect(selectedTabName(tablist)).toBe('Mercado');

      await user.click(resume);
      const pause = within(demo).getByRole('button', { name: 'Pausar apresentação' });
      advance(PHONE_AUTO_ADVANCE_MS);
      expect(selectedTabName(tablist)).toBe('Casa');

      await user.click(pause);
      expect(within(demo).getByRole('button', { name: 'Retomar apresentação' })).toBeInTheDocument();
      advance(PHONE_AUTO_ADVANCE_MS * 2);
      expect(selectedTabName(tablist)).toBe('Casa');
    });

    it('interagir dentro da tela do celular pausa e responde ao toque', async () => {
      const user = setupFakeTimerUser();
      renderPage(<LandingPage />);

      const { demo, tablist } = getPhone();
      const inicio = within(demo).getByRole('tabpanel', { name: 'Início' });
      expect(within(inicio).getByText('R$ 187,40')).toBeInTheDocument();

      await user.click(within(inicio).getByRole('button', { name: 'Paguei' }));
      expect(within(inicio).getByText('R$ 125,00')).toBeInTheDocument();
      expect(within(inicio).getByText(/luz paga em dia/i)).toBeInTheDocument();
      expect(within(demo).getByRole('button', { name: 'Retomar apresentação' })).toBeInTheDocument();

      advance(PHONE_AUTO_ADVANCE_MS * 2);
      expect(selectedTabName(tablist)).toBe('Início');

      await user.click(within(tablist).getByRole('tab', { name: 'Casa' }));
      const casa = within(demo).getByRole('tabpanel', { name: 'Casa' });
      await user.click(within(casa).getByRole('button', { name: /aceitar marina/i }));
      expect(within(casa).getByText(/você votou para aceitar/i)).toBeInTheDocument();
    });

    it('clique sintético dentro do celular (sem pointerdown/focus) também pausa o autoplay', () => {
      fakeIntervalTimers();
      renderPage(<LandingPage />);

      const { demo, tablist } = getPhone();
      expect(within(demo).getByRole('button', { name: 'Pausar apresentação' })).toBeInTheDocument();

      fireEvent.click(within(tablist).getByRole('tab', { name: 'Mercado' }));
      expect(selectedTabName(tablist)).toBe('Mercado');
      expect(within(demo).getByRole('button', { name: 'Retomar apresentação' })).toBeInTheDocument();

      advance(PHONE_AUTO_ADVANCE_MS * 3);
      expect(selectedTabName(tablist)).toBe('Mercado');
    });

    it('na aba Contas a lista "Quem já pagou a luz" usa coluna única sem grid-cols-2 para não estourar o celular', async () => {
      const user = setupUser();
      renderPage(<LandingPage />);

      const { demo, tablist } = getPhone();
      await user.click(within(tablist).getByRole('tab', { name: 'Contas' }));
      const contas = within(demo).getByRole('tabpanel', { name: 'Contas' });
      const card = within(contas).getByText('Quem já pagou a luz').parentElement;
      expect(card).not.toBeNull();

      const payersList = within(card as HTMLElement).getByRole('list');
      expect(payersList).not.toHaveClass('grid-cols-2');
      expect(payersList).toHaveClass('flex-col');

      const rows = within(payersList).getAllByRole('listitem');
      expect(rows).toHaveLength(4);
      for (const row of rows) {
        expect(row).toHaveClass('justify-between');
      }
      expect(rows[0]).toHaveTextContent(/Bruno.*pagou/);
      expect(rows[1]).toHaveTextContent(/Luiza.*pagou/);
      expect(rows[2]).toHaveTextContent(/Ana.*falta/);
      expect(rows[3]).toHaveTextContent(/Tiago.*falta/);
    });

    it('as abas do celular funcionam pelo teclado', async () => {
      const user = setupUser();
      renderPage(<LandingPage />);

      const { tablist, tabs } = getPhone();
      expect(tabs[0]).toHaveAttribute('tabindex', '0');
      expect(tabs[1]).toHaveAttribute('tabindex', '-1');

      act(() => tabs[0]?.focus());
      await user.keyboard('{ArrowRight}');
      expect(selectedTabName(tablist)).toBe('Contas');
      expect(within(tablist).getByRole('tab', { name: 'Contas' })).toHaveFocus();

      await user.keyboard('{End}');
      expect(selectedTabName(tablist)).toBe('Casa');
      await user.keyboard('{ArrowRight}');
      expect(selectedTabName(tablist)).toBe('Início');
      await user.keyboard('{ArrowLeft}');
      expect(selectedTabName(tablist)).toBe('Casa');
      await user.keyboard('{Home}');
      expect(selectedTabName(tablist)).toBe('Início');
      expect(within(tablist).getByRole('tab', { name: 'Início' })).toHaveFocus();
    });

    it('a ordem do DOM é abas e depois painel, e Tab vai da aba para dentro do painel', async () => {
      const user = setupUser();
      renderPage(<LandingPage />);

      const { demo, tablist, tabs } = getPhone();
      const panel = within(demo).getByRole('tabpanel', { name: 'Início' });
      expect(
        tablist.compareDocumentPosition(panel) & Node.DOCUMENT_POSITION_FOLLOWING,
      ).toBeTruthy();
      expect(tabs[0]).toHaveAttribute('aria-controls', panel.id);
      expect(panel).toHaveAttribute('aria-labelledby', tabs[0]?.id);

      act(() => tabs[0]?.focus());
      await user.keyboard('{ArrowRight}');
      expect(selectedTabName(tablist)).toBe('Contas');
      const contas = within(demo).getByRole('tabpanel', { name: 'Contas' });

      await user.tab();
      const focused = document.activeElement as HTMLElement;
      expect(focused).not.toBe(contas);
      expect(contas).toContainElement(focused);
      expect(focused).toHaveAccessibleName('Paguei');
    });

    it('com prefers-reduced-motion o celular nunca avança sozinho', () => {
      setPrefersReducedMotion(true);
      fakeIntervalTimers();
      renderPage(<LandingPage />);

      const { demo, tablist } = getPhone();
      advance(PHONE_AUTO_ADVANCE_MS * 5);
      expect(selectedTabName(tablist)).toBe('Início');
      expect(within(demo).queryByRole('button', { name: /pausar apresentação/i })).toBeNull();
    });

    it('ativar Paguei (Início e Contas) ou Aceitar/Recusar (Casa) pelo teclado anuncia com role="status" e preserva o foco', async () => {
      const user = setupUser();
      const first = renderPage(<LandingPage />);

      // 1) Início -> Paguei por teclado
      const inicio = within(getPhone().demo).getByRole('tabpanel', { name: 'Início' });
      const payInicio = within(inicio).getByRole('button', { name: 'Paguei' });
      act(() => payInicio.focus());
      await user.keyboard('{Enter}');
      const inicioStatus = within(inicio).getByRole('status');
      expect(inicioStatus).toHaveTextContent(/luz paga em dia/i);
      expect(inicioStatus).toHaveFocus();
      expect(document.activeElement).not.toBe(document.body);

      // 2) Casa -> Recusar por teclado
      await user.click(within(getPhone().tablist).getByRole('tab', { name: 'Casa' }));
      const casa = within(getPhone().demo).getByRole('tabpanel', { name: 'Casa' });
      const refuseBtn = within(casa).getByRole('button', { name: /recusar marina/i });
      act(() => refuseBtn.focus());
      await user.keyboard('{Enter}');
      const voteStatus = within(casa).getByRole('status');
      expect(voteStatus).toHaveTextContent(/você votou para recusar/i);
      expect(voteStatus).toHaveFocus();
      expect(document.activeElement).not.toBe(document.body);
      first.unmount();

      // 3) Contas -> Paguei por teclado (estado novo)
      renderPage(<LandingPage />);
      await user.click(within(getPhone().tablist).getByRole('tab', { name: 'Contas' }));
      const contas = within(getPhone().demo).getByRole('tabpanel', { name: 'Contas' });
      const payContas = within(contas).getByRole('button', { name: 'Paguei' });
      act(() => payContas.focus());
      await user.keyboard('{Enter}');
      const contasStatus = within(contas).getByRole('status');
      expect(contasStatus).toHaveTextContent(/pagou/i);
      expect(contasStatus).toHaveFocus();
      expect(document.activeElement).not.toBe(document.body);
    });

    it('a conversa "E se…" acrescenta balões na ordem em que o visitante pergunta', async () => {
      const user = setupUser();
      await withMockedScrollTo(async (scrollTo) => {
        renderPage(<LandingPage />);

        const faq = screen.getByRole('region', { name: /e se…/i });
        const log = within(faq).getByRole('log', { name: 'Perguntas frequentes' });
        expect(log).toHaveAttribute('aria-live', 'polite');
        expect(log.className).toMatch(/overflow-y-auto/);
        expect(log.className).toMatch(/(^| )h-\[/);

        const bubbles = () => Array.from(log.querySelectorAll('p')).map((p) => p.textContent ?? '');
        // Começa com a primeira pergunta já respondida, como no protótipo.
        expect(bubbles()).toHaveLength(2);
        expect(bubbles()[0]).toBe('E se eu atrasar uma conta?');
        expect(within(faq).queryByRole('button', { name: 'E se eu atrasar uma conta?' })).toBeNull();

        // Ordem escolhida (admin, depois domingo) é diferente da ordem da lista (domingo, admin).
        scrollTo.mockClear();
        await user.click(
          within(faq).getByRole('button', { name: 'E se o admin quiser sair da casa?' }),
        );
        await user.click(
          within(faq).getByRole('button', { name: 'E se a tarefa não for feita até domingo?' }),
        );

        const texts = bubbles();
        expect(texts).toHaveLength(6);
        expect(texts[2]).toBe('E se o admin quiser sair da casa?');
        expect(texts[3]).toMatch(/escolhe quem assume/i);
        expect(texts[4]).toBe('E se a tarefa não for feita até domingo?');
        expect(texts[5]).toMatch(/20 pontos/i);

        // Chips já usados saem da lista de opções e o histórico rola para a última mensagem.
        expect(
          within(faq).queryByRole('button', { name: 'E se o admin quiser sair da casa?' }),
        ).toBeNull();
        expect(
          within(faq).getByRole('button', { name: 'E se eu quiser mudar de casa?' }),
        ).toBeInTheDocument();
        expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'smooth' }));
      });
    });

    it('a conversa "E se…" mostra "Recomeçar" ao esgotar as perguntas e volta ao início', async () => {
      const user = setupUser();
      renderPage(<LandingPage />);

      const faq = screen.getByRole('region', { name: /e se…/i });
      const log = within(faq).getByRole('log', { name: 'Perguntas frequentes' });
      expect(within(faq).queryByRole('button', { name: 'Recomeçar a conversa' })).toBeNull();

      while (within(faq).queryAllByRole('button', { name: /^E se / }).length > 0) {
        const chip = within(faq).getAllByRole('button', { name: /^E se / })[0];
        if (chip) await user.click(chip);
      }
      expect(log.querySelectorAll('p')).toHaveLength(14);

      await user.click(within(faq).getByRole('button', { name: 'Recomeçar a conversa' }));
      expect(log.querySelectorAll('p')).toHaveLength(2);
      expect(within(faq).queryByRole('button', { name: 'Recomeçar a conversa' })).toBeNull();
      expect(within(faq).getAllByRole('button', { name: /^E se / })).toHaveLength(6);
    });

    it('com prefers-reduced-motion a conversa rola sem animação', async () => {
      setPrefersReducedMotion(true);
      const user = setupUser();
      await withMockedScrollTo(async (scrollTo) => {
        renderPage(<LandingPage />);

        const faq = screen.getByRole('region', { name: /e se…/i });
        scrollTo.mockClear();
        await user.click(within(faq).getByRole('button', { name: 'E se eu quiser mudar de casa?' }));
        expect(scrollTo).toHaveBeenLastCalledWith(expect.objectContaining({ behavior: 'auto' }));
      });
    });

    it('o bloco final tem fundo tomate e CTA de alto contraste que leva ao cadastro', () => {
      renderPage(<LandingPage />);

      const final = screen.getByRole('region', { name: /quanto você combina/i });
      expect(final).toHaveClass('bg-tomate');
      expect(final).toHaveClass('text-fundo');
      const cta = within(final).getByRole('link', { name: /criar conta grátis/i });
      expect(cta).toHaveAttribute('href', '/cadastro');
      // Branco sobre tomate-escuro, nunca tomate sobre tomate.
      expect(cta).toHaveClass('bg-fundo');
      expect(cta).toHaveClass('text-tomate-escuro');
      expect(cta.className).toMatch(/min-h-\[?(11|52)/);
    });

    it('o simulador usa os 5 critérios e anuncia o score em múltiplos de 5', async () => {
      const user = setupUser();
      renderPage(<LandingPage />);

      const final = screen.getByRole('region', { name: /quanto você combina/i });
      const live = within(final).getByRole('status', { name: /resultado da simulação/i });
      expect(live).toHaveAttribute('aria-live', 'polite');

      for (const group of [/orçamento/i, /tem pet/i, /fuma/i, /organização/i, /visitas/i]) {
        expect(within(final).getByRole('radiogroup', { name: group })).toBeInTheDocument();
      }

      const pick = async (group: RegExp, option: string) => {
        const radios = within(final).getByRole('radiogroup', { name: group });
        await user.click(within(radios).getByRole('radio', { name: option }));
      };

      const expectScore = (value: number) => {
        expect(scoreOf(live)).toBe(value);
        expect(scoreOf(live) % 5).toBe(0);
        expect(
          within(final).getByRole('img', { name: `Compatibilidade de ${value}%` }),
        ).toBeInTheDocument();
      };

      expectScore(90);
      await pick(/visitas/i, '2');
      expectScore(100);
      await pick(/fuma/i, 'Sim');
      expectScore(80);
      expect(live).toHaveTextContent(/não se fuma/i);
      await pick(/orçamento/i, 'R$ 600');
      expectScore(60);
      await pick(/organização/i, '1');
      expectScore(45);
      await pick(/tem pet/i, 'Sim');
      expectScore(25);
    });
  });

  describe('Sobre (/sobre)', () => {
    it('navega de Sobre para a seção Como funciona e posiciona o foco nela', async () => {
      const user = setupUser();
      render(
        <MemoryRouter initialEntries={['/sobre']}>
          <Routes>
            <Route path="/sobre" element={<SobrePage />} />
            <Route path="/" element={<LandingPage />} />
          </Routes>
        </MemoryRouter>,
      );

      await user.click(screen.getByRole('link', { name: 'Como funciona' }));

      const target = await screen.findByRole('region', { name: /antes de entrar, você já sabe/i });
      expect(target).toHaveFocus();
    });

    it('tem h1 de Sobre, cabeçalho público com link Sobre ativo e CTA de cadastro', () => {
      renderPage(<SobrePage />, ['/sobre']);

      expect(screen.getByRole('heading', { level: 1 })).toHaveAccessibleName(/sobre/i);
      const header = screen.getByRole('banner');
      const sobreLink = within(header).getByRole('link', { name: 'Sobre' });
      expect(sobreLink).toHaveAttribute('aria-current', 'page');
      expect(sobreLink).toHaveClass('text-tomate-escuro', 'font-bold');
      expect(within(header).getByRole('link', { name: 'Criar conta' })).toHaveAttribute(
        'href',
        '/cadastro',
      );
      const main = screen.getByRole('main');
      expect(within(main).getByRole('link', { name: /criar conta grátis/i })).toHaveAttribute(
        'href',
        '/cadastro',
      );
      expect(document.body.textContent ?? '').not.toMatch(ICON_LIKE_CHARS);
    });

    it('mostra a tabela dos 5 critérios de compatibilidade', () => {
      renderPage(<SobrePage />);

      const table = screen.getByRole('table', { name: /como a compatibilidade é calculada/i });
      const headers = within(table).getAllByRole('columnheader').map((th) => th.textContent);
      expect(headers).toEqual(['Critério', 'Como pontua', 'Máx.']);

      const rowHeaders = within(table).getAllByRole('rowheader').map((th) => th.textContent);
      expect(rowHeaders).toEqual(['Orçamento', 'Pets', 'Cigarro', 'Organização', 'Visitas']);

      for (const name of rowHeaders) {
        const row = within(table).getByRole('row', { name: new RegExp(`^${name}`) });
        expect(within(row).getByRole('cell', { name: '20' })).toBeInTheDocument();
      }
      expect(within(table).getAllByText(/cada nível de diferença/i)).toHaveLength(2);
    });

    it('usa os títulos do protótipo: Seus dados e O projeto', () => {
      renderPage(<SobrePage />);

      const titles = screen
        .getAllByRole('heading', { level: 2 })
        .map((heading) => heading.textContent);
      expect(titles).toContain('Seus dados');
      expect(titles).toContain('O projeto');
      expect(screen.queryByRole('heading', { name: /privacidade e segurança/i })).toBeNull();
      expect(screen.queryByRole('heading', { name: /trabalho final de tds/i })).toBeNull();
    });

    it('a seção da compatibilidade fica em tinta com texto claro', () => {
      renderPage(<SobrePage />);

      const compat = screen.getByRole('region', { name: /como a compatibilidade é calculada/i });
      expect(compat).toHaveClass('bg-tinta');
      expect(compat).toHaveClass('text-fundo');
    });

    it('explica privacidade e segurança', () => {
      renderPage(<SobrePage />);

      const privacy = screen.getByRole('region', { name: /seus dados/i });
      expect(privacy).toHaveTextContent(/HttpOnly/);
      expect(privacy).toHaveTextContent(/criptografia/i);
      expect(privacy).toHaveTextContent(/permissões/i);
      expect(privacy).toHaveTextContent(/hash/i);
    });

    it('a seção Design usa fundo branco (sem bg-superficie) e evita colisões superfície-sobre-superfície', () => {
      renderPage(<SobrePage />, ['/sobre']);

      const design = screen.getByRole('region', { name: /o jeito do nosso teto/i });
      expect(design).toHaveClass('bg-fundo');
      expect(design).not.toHaveClass('bg-superficie');

      const surfaceNodes = Array.from(design.querySelectorAll('.bg-superficie'));
      expect(surfaceNodes.length).toBeGreaterThan(0);
      for (const node of surfaceNodes) {
        expect(node.parentElement?.closest('.bg-superficie')).toBeNull();
      }

      const typoCard = within(design)
        .getByText(/Tipografia · Bricolage Grotesque/i)
        .closest('div[class*="rounded-[28px]"]');
      expect(typoCard).toHaveClass('border', 'border-linha');

      const ruleCard = within(design)
        .getByRole('heading', { name: /Pílulas e cantos generosos/i })
        .closest('li');
      expect(ruleCard).toHaveClass('border', 'border-linha');

      const leftSample = within(design)
        .getByText('Componentes')
        .closest('div[class*="rounded-[28px]"]');
      expect(leftSample).toHaveClass('bg-fundo', 'border', 'border-linha');
    });

    it('traz uma amostra interativa do design system', async () => {
      const user = setupUser();
      renderPage(<SobrePage />);

      const ds = screen.getByRole('region', { name: /o jeito do nosso teto/i });
      expect(within(ds).getByRole('button', { name: 'Ação principal' })).toBeInTheDocument();
      expect(within(ds).getByRole('button', { name: 'Secundária' })).toBeInTheDocument();

      const period = within(ds).getByRole('radiogroup', { name: /período/i });
      expect(within(period).getByRole('radio', { name: 'Semana' })).toHaveAttribute(
        'aria-checked',
        'true',
      );
      await user.click(within(period).getByRole('radio', { name: 'Mês' }));
      expect(within(period).getByRole('radio', { name: 'Mês' })).toHaveAttribute(
        'aria-checked',
        'true',
      );

      const toggle = within(ds).getByRole('switch', { name: /avisar quando a conta vencer/i });
      expect(toggle).toHaveAttribute('aria-checked', 'false');
      await user.click(toggle);
      expect(toggle).toHaveAttribute('aria-checked', 'true');

      const vagas = within(ds).getByRole('spinbutton', { name: 'Vagas' });
      expect(vagas).toHaveValue('1');
      await user.click(within(ds).getByRole('button', { name: 'Aumentar Vagas' }));
      expect(vagas).toHaveValue('2');

      const louca = within(ds).getByRole('checkbox', { name: /lavar a louça/i });
      await user.click(louca);
      expect(louca).toBeChecked();

      await user.click(within(ds).getByRole('button', { name: 'Paguei' }));
      expect(within(ds).getByText(/luz paga em dia/i)).toBeInTheDocument();
    });

    it('ativar Paguei na amostra de design pelo teclado preserva o foco na confirmação', async () => {
      const user = setupUser();
      renderPage(<SobrePage />);

      const ds = screen.getByRole('region', { name: /o jeito do nosso teto/i });
      const payButton = within(ds).getByRole('button', { name: 'Paguei' });
      act(() => payButton.focus());
      await user.keyboard('{Enter}');

      const confirmation = within(ds).getByRole('status');
      expect(confirmation).toHaveTextContent(/luz paga em dia/i);
      const focused = document.activeElement as HTMLElement | null;
      expect(focused).not.toBe(document.body);
      expect(focused).toHaveAttribute('tabindex', '-1');
      expect(focused).toContainElement(confirmation);
    });
  });
});
