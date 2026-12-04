import {
  AlertCircle,
  CheckCircle2,
  Clock,
  House,
  ListChecks,
  Pause,
  Play,
  Receipt,
  Users,
  ShoppingCart,
  type LucideIcon,
} from 'lucide-react';
import {
  forwardRef,
  useEffect,
  useId,
  useRef,
  useState,
  type HTMLAttributes,
  type KeyboardEvent,
  type ReactNode,
} from 'react';
import { Avatar, ChecklistItem, CompatibilityRing, StatusChip } from '../../components';
import { useJellyIndicator } from '../../motion/useJellyIndicator';
import { useReducedMotion } from '../../motion/useReducedMotion';

/** Intervalo da troca automática de aba (mesmo ritmo do protótipo E-landing-final). */
export const PHONE_AUTO_ADVANCE_MS = 3800;

interface PhoneTab {
  key: 'inicio' | 'contas' | 'tarefas' | 'mercado' | 'casa';
  label: string;
  icon: LucideIcon;
}

const TABS: PhoneTab[] = [
  { key: 'inicio', label: 'Início', icon: House },
  { key: 'contas', label: 'Contas', icon: Receipt },
  { key: 'tarefas', label: 'Tarefas', icon: ListChecks },
  { key: 'mercado', label: 'Mercado', icon: ShoppingCart },
  { key: 'casa', label: 'Casa', icon: Users },
];

const MARKET_ITEMS = [
  { key: 'detergente', name: 'Detergente' },
  { key: 'cafe', name: 'Café' },
  { key: 'papel', name: 'Papel higiênico' },
] as const;

type MarketKey = (typeof MARKET_ITEMS)[number]['key'];
type Vote = 'sim' | 'nao' | null;

const PILL_DARK =
  'nt-press inline-flex min-h-11 shrink-0 items-center justify-center rounded-full bg-tinta px-3.5 text-xs font-bold text-fundo hover:opacity-90 cursor-pointer motion-reduce:transition-none';

function ScreenTitle({ kicker, title }: { kicker: string; title: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      <p className="text-xs font-semibold text-legenda">{kicker}</p>
      <p className="text-xl font-extrabold leading-tight tracking-tight text-tinta">{title}</p>
    </div>
  );
}

const Row = forwardRef<HTMLDivElement, HTMLAttributes<HTMLDivElement>>(function Row(
  { children, className = '', ...rest },
  ref,
) {
  return (
    <div
      ref={ref}
      className={`flex items-center gap-2.5 rounded-2xl px-3 py-2.5 text-[13px] ${className}`}
      {...rest}
    >
      {children}
    </div>
  );
});

/**
 * Celular da landing: cinco telas fiéis ao app (Início, Contas, Tarefas,
 * Mercado, Casa) que trocam sozinhas e respondem ao toque. Qualquer toque ou
 * foco dentro do celular pausa a apresentação; o botão abaixo retoma. Com
 * `prefers-reduced-motion: reduce` nunca há troca automática.
 */
export function InteractivePhoneDemo() {
  const baseId = useId();
  const reducedMotion = useReducedMotion();
  const [active, setActive] = useState(0);
  const [paused, setPaused] = useState(false);
  const [paid, setPaid] = useState(false);
  const [louca, setLouca] = useState(false);
  const [buying, setBuying] = useState<Record<MarketKey, boolean>>({
    detergente: false,
    cafe: false,
    papel: false,
  });
  const [vote, setVote] = useState<Vote>(null);

  const tablistRef = useRef<HTMLDivElement>(null);
  const tabRefs = useRef<Array<HTMLButtonElement | null>>([]);
  const inicioPaidStatusRef = useRef<HTMLDivElement>(null);
  const contasPaidStatusRef = useRef<HTMLSpanElement>(null);
  const voteStatusRef = useRef<HTMLParagraphElement>(null);
  const pendingFocusRef = useRef<'inicio-paid' | 'contas-paid' | 'casa-vote' | null>(null);
  const indicator = useJellyIndicator(tablistRef, active);

  const autoplay = !reducedMotion && !paused;

  useEffect(() => {
    if (!autoplay) return;
    const id = window.setInterval(() => {
      setActive((current) => (current + 1) % TABS.length);
    }, PHONE_AUTO_ADVANCE_MS);
    return () => window.clearInterval(id);
  }, [autoplay]);

  useEffect(() => {
    const target = pendingFocusRef.current;
    if (!target) return;
    if (target === 'inicio-paid' && paid) {
      pendingFocusRef.current = null;
      inicioPaidStatusRef.current?.focus();
    } else if (target === 'contas-paid' && paid) {
      pendingFocusRef.current = null;
      contasPaidStatusRef.current?.focus();
    } else if (target === 'casa-vote' && vote !== null) {
      pendingFocusRef.current = null;
      voteStatusRef.current?.focus();
    }
  }, [paid, vote]);

  const pause = () => setPaused(true);

  const handlePay = (source: 'inicio' | 'contas') => {
    pendingFocusRef.current = source === 'inicio' ? 'inicio-paid' : 'contas-paid';
    setPaid(true);
  };

  const handleVote = (choice: Exclude<Vote, null>) => {
    pendingFocusRef.current = 'casa-vote';
    setVote(choice);
  };

  const selectTab = (index: number, focus = false) => {
    const next = (index + TABS.length) % TABS.length;
    setActive(next);
    if (focus) tabRefs.current[next]?.focus();
  };

  const handleTabKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    switch (event.key) {
      case 'ArrowRight':
        event.preventDefault();
        selectTab(index + 1, true);
        break;
      case 'ArrowLeft':
        event.preventDefault();
        selectTab(index - 1, true);
        break;
      case 'Home':
        event.preventDefault();
        selectTab(0, true);
        break;
      case 'End':
        event.preventDefault();
        selectTab(TABS.length - 1, true);
        break;
      default:
        break;
    }
  };

  const debt = paid ? 'R$ 125,00' : 'R$ 187,40';
  const points = paid ? 350 : 340;
  const buyingCount = MARKET_ITEMS.filter((item) => buying[item.key]).length;
  /**
   * Painel sem controle focável vira ele mesmo um alvo de Tab (padrão APG); com
   * controles, o Tab vai direto para o primeiro deles.
   */
  const panelHasControls: Record<PhoneTab['key'], boolean> = {
    inicio: !paid,
    contas: !paid,
    tarefas: true,
    mercado: true,
    casa: vote === null,
  };
  const tabId = (index: number) => `${baseId}-tab-${index}`;
  const panelId = (index: number) => `${baseId}-panel-${index}`;

  const screens: Record<PhoneTab['key'], ReactNode> = {
    inicio: (
      <div className="flex flex-col gap-3">
        <ScreenTitle kicker="República Jabuticaba" title="Bom dia, Ana" />
        <Row className="bg-atrasado-fundo text-atrasado-texto">
          <AlertCircle aria-hidden="true" className="size-4 shrink-0" />
          <span className="flex-1 font-semibold">Limpar banheiro está atrasada · Luiza</span>
        </Row>
        {paid ? (
          <Row
            ref={inicioPaidStatusRef}
            role="status"
            tabIndex={-1}
            className="bg-feito-fundo text-feito-texto focus-visible:outline-offset-2"
          >
            <CheckCircle2 aria-hidden="true" className="size-4 shrink-0" />
            <span className="flex-1 font-semibold">Luz paga em dia · +10 pontos</span>
          </Row>
        ) : (
          <Row className="bg-vence-logo-fundo text-vence-logo-texto">
            <Clock aria-hidden="true" className="size-4 shrink-0" />
            <span className="flex-1 font-semibold">Luz vence em 2 dias</span>
            <button type="button" className={PILL_DARK} onClick={() => handlePay('inicio')}>
              Paguei
            </button>
          </Row>
        )}
        <div className="flex flex-col gap-1 rounded-3xl bg-tomate px-4 py-3.5 text-fundo">
          <p className="text-[13px] font-semibold">Você deve à casa</p>
          <p className="text-[28px] font-extrabold leading-none tracking-tight">{debt}</p>
        </div>
        <div className="flex flex-col gap-2 rounded-3xl bg-superficie px-4 py-3">
          <p className="text-[13px] font-bold text-tinta">Pra você esta semana</p>
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold text-tinta">Lavar a louça</span>
            <StatusChip tone="pontos">
              {paid ? `${points} pts · +10 pela luz em dia` : `${points} pts · +20 louça no prazo`}
            </StatusChip>
          </div>
        </div>
      </div>
    ),
    contas: (
      <div className="flex flex-col gap-3">
        <ScreenTitle kicker={`Suas parcelas · ${debt}`} title="Contas" />
        <ul className="flex flex-col gap-2">
          <li>
            <Row className="bg-superficie text-tinta">
              <span className="flex flex-1 flex-col">
                <span className="font-bold">Luz</span>
                {paid ? (
                  <span className="text-xs font-bold text-feito-texto">paga em dia</span>
                ) : (
                  <span className="text-xs text-vence-logo-texto">vence 28/11</span>
                )}
              </span>
              <span className="font-extrabold">R$ 62,40</span>
              {paid ? (
                <StatusChip
                  ref={contasPaidStatusRef}
                  role="status"
                  tabIndex={-1}
                  tone="feito"
                  className="focus-visible:outline-offset-2"
                >
                  pagou
                </StatusChip>
              ) : (
                <button type="button" className={PILL_DARK} onClick={() => handlePay('contas')}>
                  Paguei
                </button>
              )}
            </Row>
          </li>
          <li>
            <Row className="bg-superficie text-tinta">
              <span className="flex flex-1 flex-col">
                <span className="font-bold">Gás</span>
                <span className="text-xs text-legenda">vence 01/12</span>
              </span>
              <span className="font-extrabold">R$ 100,00</span>
            </Row>
          </li>
          <li>
            <Row className="bg-superficie text-tinta">
              <span className="flex flex-1 flex-col">
                <span className="font-bold">Internet</span>
                <span className="text-xs text-legenda">vence 05/12</span>
              </span>
              <span className="font-extrabold">R$ 25,00</span>
            </Row>
          </li>
        </ul>
        <div className="flex flex-col gap-2 rounded-3xl border border-linha px-4 py-3">
          <p className="text-[13px] font-bold text-tinta">Quem já pagou a luz</p>
          <ul className="flex flex-col gap-2">
            {[
              { name: 'Bruno', ok: true },
              { name: 'Luiza', ok: true },
              { name: 'Ana', ok: paid },
              { name: 'Tiago', ok: false },
            ].map((person) => (
              <li
                key={person.name}
                className="flex items-center justify-between gap-2 text-[13px] font-semibold"
              >
                <span className="flex min-w-0 items-center gap-2">
                  <Avatar name={person.name} size="sm" />
                  <span className="min-w-0 truncate text-tinta">{person.name}</span>
                </span>
                <StatusChip tone={person.ok ? 'feito' : 'vence-logo'} className="shrink-0">
                  {person.ok ? 'pagou' : 'falta'}
                </StatusChip>
              </li>
            ))}
          </ul>
        </div>
      </div>
    ),
    tarefas: (
      <div className="flex flex-col gap-3">
        <ScreenTitle kicker="Esta semana · fecha domingo" title="Tarefas" />
        <ChecklistItem
          checked={louca}
          onCheckedChange={setLouca}
          label="Lavar a louça"
          meta={louca ? 'Ana · feita' : 'Ana · toque quando fizer'}
        />
        <ul className="flex flex-col gap-2">
          <li>
            <Row className="bg-atrasado-fundo text-atrasado-texto">
              <span className="flex-1 font-bold">Limpar banheiro</span>
              <span className="text-xs font-semibold">Luiza · atrasada</span>
            </Row>
          </li>
          <li>
            <Row className="bg-superficie text-tinta">
              <span className="flex-1 font-bold">Tirar o lixo</span>
              <span className="text-xs text-legenda">Tiago</span>
            </Row>
          </li>
          <li>
            <Row className="bg-superficie text-tinta">
              <span className="flex-1 font-bold">Varrer a sala</span>
              <span className="text-xs text-legenda">Bruno</span>
            </Row>
          </li>
        </ul>
        <p className="text-xs text-legenda">
          No domingo, quem fez no prazo ganha 20 pontos e a roda gira.
        </p>
      </div>
    ),
    mercado: (
      <div className="flex flex-col gap-3">
        <ScreenTitle
          kicker={buyingCount ? `4 itens faltando · você vai comprar ${buyingCount}` : '4 itens faltando'}
          title="Mercado"
        />
        <ul className="flex flex-col gap-2">
          <li>
            <Row className="bg-superficie text-tinta">
              <span className="flex-1 font-bold">Arroz 5 kg</span>
              <span className="text-xs text-legenda">Bruno compra</span>
            </Row>
          </li>
          {MARKET_ITEMS.map((item) => {
            const mine = buying[item.key];
            return (
              <li key={item.key}>
                <Row className="bg-superficie text-tinta">
                  <span className="flex-1 font-bold">{item.name}</span>
                  <button
                    type="button"
                    aria-pressed={mine}
                    onClick={() => setBuying((prev) => ({ ...prev, [item.key]: !prev[item.key] }))}
                    className={[
                      'nt-press inline-flex min-h-11 items-center rounded-full px-3 text-xs font-extrabold cursor-pointer motion-reduce:transition-none',
                      mine
                        ? 'bg-tomate text-fundo'
                        : 'border-[1.5px] border-tomate bg-transparent text-tomate-escuro',
                    ].join(' ')}
                  >
                    {mine ? 'Você compra' : 'Eu compro'}
                    <span className="sr-only"> {item.name}</span>
                  </button>
                </Row>
              </li>
            );
          })}
        </ul>
        <p className="text-xs text-legenda">Comprou o que outra pessoa anotou? +5 pontos.</p>
      </div>
    ),
    casa: (
      <div className="flex flex-col gap-3">
        <ScreenTitle kicker="4 moradores · 1 vaga aberta" title="República Jabuticaba" />
        <div className="flex -space-x-2">
          {['Ana', 'Bruno', 'Luiza', 'Tiago'].map((name) => (
            <Avatar key={name} name={name} size="sm" className="ring-2 ring-fundo" />
          ))}
        </div>
        <p className="text-[13px] font-bold text-tinta">
          {vote ? '1 candidato espera seu voto' : '2 candidatos esperam seu voto'}
        </p>
        <div className="flex flex-col gap-2.5 rounded-3xl bg-superficie p-3">
          <div className="flex items-center gap-3">
            <CompatibilityRing score={85} size="sm" />
            <span className="flex flex-1 flex-col">
              <span className="text-sm font-extrabold text-tinta">Marina Costa</span>
              <span className="text-xs text-legenda">420 pts · 8 meses no Nosso Teto</span>
            </span>
          </div>
          {vote ? (
            <p
              ref={voteStatusRef}
              role="status"
              tabIndex={-1}
              className="rounded-lg text-xs font-bold text-feito-texto focus-visible:outline-offset-2"
            >
              {vote === 'sim'
                ? 'Você votou para aceitar · faltam 2 votos'
                : 'Você votou para recusar · faltam 2 votos'}
            </p>
          ) : (
            <div className="flex gap-2">
              <button
                type="button"
                aria-label="Aceitar Marina Costa"
                onClick={() => handleVote('sim')}
                className="nt-press inline-flex min-h-11 flex-1 items-center justify-center rounded-full bg-tomate px-3 text-xs font-bold text-fundo cursor-pointer motion-reduce:transition-none"
              >
                Aceitar
              </button>
              <button
                type="button"
                aria-label="Recusar Marina Costa"
                onClick={() => handleVote('nao')}
                className="nt-press inline-flex min-h-11 flex-1 items-center justify-center rounded-full border-2 border-tinta px-3 text-xs font-bold text-tinta cursor-pointer motion-reduce:transition-none"
              >
                Recusar
              </button>
            </div>
          )}
        </div>
        <div className="flex items-center gap-3 rounded-3xl border border-linha p-3">
          <CompatibilityRing score={70} size="sm" />
          <span className="flex flex-1 flex-col">
            <span className="text-sm font-extrabold text-tinta">Rafael Fontes</span>
            <span className="text-xs text-legenda">Novo no Nosso Teto</span>
          </span>
        </div>
      </div>
    ),
  };

  return (
    <section aria-label="Demonstração do app" className="flex flex-col items-center gap-4">
      <div
        onPointerDownCapture={pause}
        onClickCapture={pause}
        onFocusCapture={pause}
        className="relative flex h-[640px] w-full max-w-[330px] flex-col overflow-hidden rounded-[46px] border-[10px] border-tinta bg-fundo shadow-[0_24px_60px_-20px_color-mix(in_oklch,var(--color-tinta)_35%,transparent)]"
      >
        <div aria-hidden="true" className="order-1 flex items-center justify-between px-6 pb-1 pt-3 text-xs font-bold text-tinta">
          <span>9:41</span>
          <span className="h-5 w-20 rounded-full bg-tinta" />
          <span>5G</span>
        </div>

        <div
          ref={tablistRef}
          role="tablist"
          aria-label="Telas do app"
          className="relative order-3 flex border-t border-linha bg-fundo px-2 pb-3 pt-1.5"
        >
          {indicator.ready && (
            <span
              aria-hidden="true"
              className="nt-ind top-1.5 bottom-3 rounded-2xl bg-tomate/10"
              style={indicator.style}
            />
          )}
          {TABS.map((tab, index) => {
            const selected = index === active;
            const Icon = tab.icon;
            return (
              <button
                key={tab.key}
                ref={(el) => {
                  tabRefs.current[index] = el;
                }}
                id={tabId(index)}
                type="button"
                role="tab"
                aria-selected={selected}
                aria-controls={panelId(index)}
                tabIndex={selected ? 0 : -1}
                data-jelly-item="true"
                onClick={() => selectTab(index)}
                onKeyDown={(event) => handleTabKeyDown(event, index)}
                className={[
                  'nt-press relative z-[1] flex min-h-12 flex-1 flex-col items-center justify-center gap-0.5 rounded-2xl text-[11px] cursor-pointer transition-colors duration-300 motion-reduce:transition-none',
                  selected
                    ? `font-extrabold text-tomate-escuro ${indicator.ready ? '' : 'bg-tomate/10'}`
                    : 'font-semibold text-legenda hover:text-tinta',
                ].join(' ')}
              >
                <Icon aria-hidden="true" className="size-5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
        <div className="relative order-2 min-h-0 flex-1 overflow-y-auto px-4 pb-3 pt-2">
          {TABS.map((tab, index) => (
            <div
              key={tab.key}
              id={panelId(index)}
              role="tabpanel"
              aria-labelledby={tabId(index)}
              hidden={index !== active}
              tabIndex={panelHasControls[tab.key] ? undefined : 0}
              className="nt-rise rounded-2xl focus-visible:outline-offset-4"
            >
              {screens[tab.key]}
            </div>
          ))}
        </div>

      </div>

      <div className="flex min-h-11 flex-wrap items-center justify-center gap-3 text-center">
        <p className="text-sm text-legenda">
          {reducedMotion
            ? 'Toque nas abas para ver cada tela.'
            : paused
              ? 'Você está no controle: toque à vontade.'
              : 'Passando sozinho · toque em qualquer coisa para usar.'}
        </p>
        {!reducedMotion && (
          <button
            type="button"
            onClick={() => setPaused((value) => !value)}
            className="nt-press inline-flex min-h-11 items-center gap-2 rounded-full border-2 border-tinta px-4 text-sm font-bold text-tinta hover:bg-superficie cursor-pointer motion-reduce:transition-none"
          >
            {paused ? (
              <Play aria-hidden="true" className="size-4" />
            ) : (
              <Pause aria-hidden="true" className="size-4" />
            )}
            {paused ? 'Retomar apresentação' : 'Pausar apresentação'}
          </button>
        )}
      </div>
    </section>
  );
}
