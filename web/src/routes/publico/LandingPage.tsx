import { ArrowRight } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Link, useLocation } from 'react-router-dom';
import { Button, CompatibilityRing, Logo } from '../../components';
import { useScrollReveal } from '../../motion/useScrollReveal';
import { paths } from '../paths';
import { CompatibilitySimulator } from './CompatibilitySimulator';
import { FaqConversation } from './FaqConversation';
import { InteractivePhoneDemo } from './InteractivePhoneDemo';
import { HOW_IT_WORKS_ID, PublicHeader } from './PublicHeader';

/** A cor vem da seção: tinta por padrão, fundo nas seções escuras. */
const SECTION_TITLE = 'text-[32px] font-extrabold leading-[1.05] tracking-[-0.03em] md:text-[46px]';

/** Seção que sobe ao entrar na tela; o conteúdo é visível por padrão. */
function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reveal = useScrollReveal(ref);
  return (
    <div ref={ref} className={[reveal.className, className].filter(Boolean).join(' ')}>
      {children}
    </div>
  );
}

const MATCH_CRITERIA = [
  { label: 'Orçamento', points: 20 },
  { label: 'Pets', points: 20 },
  { label: 'Cigarro', points: 20 },
  { label: 'Organização', points: 15 },
  { label: 'Visitas', points: 10 },
];

type NoteKind = 'conta' | 'tarefa' | 'feito' | 'mercado' | 'ponto' | 'casa';

const NOTE_CLASSES: Record<NoteKind, string> = {
  conta: 'bg-vence-logo-fundo text-vence-logo-texto',
  tarefa: 'bg-atrasado-fundo text-atrasado-texto',
  feito: 'bg-feito-fundo text-feito-texto',
  mercado: 'bg-superficie text-tinta',
  ponto: 'border border-pontos-borda bg-pontos-fundo text-pontos-texto',
  casa: 'bg-tomate text-fundo',
};

interface WeekNote {
  kind: NoteKind;
  title: string;
  detail: string;
}

const WEEK: Array<{ day: string; notes: WeekNote[] }> = [
  {
    day: 'Seg',
    notes: [
      { kind: 'conta', title: 'Bruno lançou a luz', detail: 'R$ 62,40 para cada' },
      { kind: 'mercado', title: 'Falta arroz', detail: 'Bruno compra' },
    ],
  },
  {
    day: 'Ter',
    notes: [
      { kind: 'feito', title: 'Luiza pagou a luz', detail: 'Dentro do prazo' },
      { kind: 'ponto', title: '+10 Luiza', detail: 'Conta em dia' },
    ],
  },
  {
    day: 'Qua',
    notes: [
      { kind: 'tarefa', title: 'Louça é da Ana', detail: 'Até domingo' },
      { kind: 'mercado', title: 'Detergente', detail: 'Ana: eu compro' },
    ],
  },
  {
    day: 'Qui',
    notes: [
      { kind: 'feito', title: 'Ana lavou a louça', detail: 'Marcou como feita' },
      { kind: 'ponto', title: '+5 Ana', detail: 'Comprou o que o Tiago anotou' },
    ],
  },
  {
    day: 'Sex',
    notes: [
      { kind: 'casa', title: 'Marina pediu vaga', detail: '85% de compatibilidade' },
      { kind: 'feito', title: 'Bruno votou sim', detail: 'Faltam 3 votos' },
    ],
  },
  {
    day: 'Sáb',
    notes: [
      { kind: 'tarefa', title: 'Banheiro sem limpar', detail: 'Luiza, ainda dá tempo' },
      { kind: 'conta', title: 'Gás vence segunda', detail: 'R$ 100,00 cada' },
    ],
  },
  {
    day: 'Dom',
    notes: [
      { kind: 'ponto', title: 'Ciclo fechou', detail: '+20 Ana pela louça' },
      { kind: 'tarefa', title: 'Banheiro atrasado', detail: 'Continua com a Luiza' },
    ],
  },
];

const STEPS = [
  {
    when: 'Uns 3 minutos',
    title: 'Conte como você vive',
    text: 'Orçamento, pets, cigarro, organização e visitas. É o que pesa no match.',
  },
  {
    when: 'Na hora',
    title: 'Veja quem combina',
    text: 'Cada casa com vaga mostra sua compatibilidade de 0 a 100.',
  },
  {
    when: 'Alguns dias',
    title: 'Peça a vaga',
    text: 'Os moradores veem seu perfil e votam: maioria ou unanimidade, a casa escolhe.',
  },
  {
    when: 'No dia da mudança',
    title: 'Entre e combine o resto',
    text: 'Aceito, você escolhe se cancela os outros pedidos e já recebe suas tarefas.',
  },
];

/** Verdadeiro só quando o conteúdo passa da largura visível (a semana no celular). */
function useScrolls(ref: RefObject<HTMLElement | null>): boolean {
  const [scrolls, setScrolls] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const measure = () => setScrolls(el.scrollWidth > el.clientWidth + 1);
    measure();
    window.addEventListener('resize', measure);
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(el);
    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
    };
  }, [ref]);
  return scrolls;
}

function SignUpCta({ className = '' }: { className?: string }) {
  return (
    <Button asChild size="lg" className={className}>
      <Link to={paths.cadastro}>
        Criar conta grátis
        <ArrowRight aria-hidden="true" className="size-5" />
      </Link>
    </Button>
  );
}

/** Landing pública (E-landing-final): hero com celular, seções editoriais, "E se…" e simulador. */
export function LandingPage() {
  const ids = useId();
  const { hash, key } = useLocation();
  const howRef = useRef<HTMLElement>(null);
  const weekScrollRef = useRef<HTMLDivElement>(null);
  const weekScrolls = useScrolls(weekScrollRef);
  const heroId = `${ids}-hero`;
  const matchId = `${ids}-match`;
  const weekId = `${ids}-week`;
  const stepsId = `${ids}-steps`;
  const finalId = `${ids}-final`;

  useEffect(() => {
    const target = howRef.current;
    if (hash === `#${HOW_IT_WORKS_ID}` && target) {
      target.focus({ preventScroll: true });
      target.scrollIntoView();
    }
  }, [hash, key]);

  return (
    <div className="min-h-screen bg-fundo text-tinta">
      <PublicHeader />

      <main>
        <section aria-labelledby={heroId} className="px-5 pb-16 pt-10 md:px-8 md:pb-24 md:pt-16">
          <div className="mx-auto grid max-w-6xl items-center gap-12 lg:grid-cols-[minmax(0,1fr)_auto] lg:gap-16">
            <div className="nt-rise flex flex-col gap-6">
              <h1
                id={heroId}
                className="text-[40px] font-extrabold leading-[1.02] tracking-[-0.035em] text-tinta md:text-[66px]"
              >
                <span className="sr-only">Nosso Teto: </span>
                Morar junto dá certo quando tudo fica combinado.
              </h1>
              <p className="max-w-xl text-lg text-texto-suave md:text-xl">
                Ache uma república que combina com seu jeito. Depois, contas, tarefas e mercado
                ficam num lugar só, à vista da casa toda.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <SignUpCta />
                <Button asChild variant="secondary" size="lg">
                  <Link to={paths.entrar}>Já tenho conta</Link>
                </Button>
              </div>
            </div>
            <InteractivePhoneDemo />
          </div>
        </section>

        <section
          id={HOW_IT_WORKS_ID}
          ref={howRef}
          tabIndex={-1}
          aria-labelledby={matchId}
          className="scroll-mt-20 bg-superficie px-5 py-16 md:px-8 md:py-24"
        >
          <Reveal className="mx-auto grid max-w-6xl items-center gap-10 md:grid-cols-2 md:gap-16">
            <div className="flex flex-col gap-4">
              <h2 id={matchId} className={SECTION_TITLE}>
                Antes de entrar, você já sabe se combina.
              </h2>
              <p className="max-w-lg text-lg text-texto-suave">
                Seu perfil é comparado com as regras de cada casa em cinco pontos: orçamento, pets,
                cigarro, organização e visitas. A casa vê o mesmo número e vota para aceitar você.
              </p>
            </div>
            <div className="flex flex-col gap-5 rounded-[32px] bg-fundo p-6">
              <div className="flex items-center gap-4">
                <CompatibilityRing score={85} size="lg" />
                <div className="flex flex-col gap-0.5">
                  <p className="text-xl font-extrabold text-tinta">República Jabuticaba</p>
                  <p className="text-[13px] text-legenda">
                    R$ 850 por vaga · 1 vaga aberta · 4 moradores
                  </p>
                </div>
              </div>
              <ul className="flex flex-col gap-3">
                {MATCH_CRITERIA.map((criterion) => (
                  <li key={criterion.label} className="flex flex-col gap-1.5">
                    <div className="flex justify-between text-sm">
                      <span className="font-semibold text-tinta">{criterion.label}</span>
                      <span className="font-extrabold text-tinta">{criterion.points} / 20</span>
                    </div>
                    <span aria-hidden="true" className="block h-2 overflow-hidden rounded-full bg-linha">
                      <span
                        className="block h-full rounded-full bg-tomate"
                        style={{ width: `${criterion.points * 5}%` }}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </section>

        <section aria-labelledby={weekId} className="px-5 py-16 md:px-8 md:py-24">
          <Reveal className="mx-auto flex max-w-6xl flex-col gap-10">
            <h2 id={weekId} className={`${SECTION_TITLE} max-w-3xl`}>
              Segunda chega a conta. Quarta, a louça. Domingo, ninguém briga.
            </h2>
            <div
              ref={weekScrollRef}
              {...(weekScrolls
                ? { role: 'region', tabIndex: 0, 'aria-label': 'Semana da república' }
                : {})}
              className="-mx-5 snap-x snap-mandatory scroll-px-5 overflow-x-auto bg-superficie px-5 py-3.5 md:-mx-8 md:scroll-px-8 md:px-8 xl:mx-0 xl:snap-none xl:overflow-visible xl:rounded-[32px] xl:p-5"
            >
              <ol className="flex gap-2.5 xl:grid xl:grid-cols-7">
                {WEEK.map(({ day, notes }) => (
                  <li
                    key={day}
                    className="flex w-[150px] flex-none snap-start flex-col gap-2.5 rounded-[20px] bg-fundo p-3 xl:min-h-[300px] xl:w-auto xl:min-w-0"
                  >
                    <p className="px-1 text-sm font-extrabold text-tinta">{day}</p>
                    {notes.map((note) => (
                      <div
                        key={note.title}
                        className={`flex flex-col gap-0.5 rounded-[14px] p-2.5 ${NOTE_CLASSES[note.kind]}`}
                      >
                        <span className="break-words text-[13px] font-bold leading-snug">
                          {note.title}
                        </span>
                        <span className="break-words text-xs leading-snug">{note.detail}</span>
                      </div>
                    ))}
                  </li>
                ))}
              </ol>
            </div>
            <p className="-mt-6 text-[13px] text-legenda xl:hidden">
              Deslize para ver a semana toda.
            </p>
          </Reveal>
        </section>

        <section
          aria-labelledby={stepsId}
          className="bg-tinta px-5 py-16 text-fundo md:px-8 md:py-24"
        >
          <Reveal className="mx-auto flex max-w-6xl flex-col gap-10">
            <h2 id={stepsId} className={`${SECTION_TITLE} max-w-3xl`}>
              Do perfil à chave, em quatro passos.
            </h2>
            <div className="relative">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-6 bottom-10 left-[23px] w-[3px] rounded-full bg-tomate md:hidden"
              />
              <div
                aria-hidden="true"
                className="pointer-events-none absolute top-[23px] right-[calc(25%-42px)] left-6 hidden h-[3px] rounded-full bg-tomate md:block"
              />
              <ol className="relative grid gap-8 md:grid-cols-4 md:gap-6">
                {STEPS.map((step, index) => (
                  <li key={step.title} className="flex items-start gap-4 md:flex-col md:gap-2.5">
                    <span
                      aria-hidden="true"
                      className="relative inline-flex size-12 shrink-0 items-center justify-center rounded-full bg-tomate text-xl font-extrabold text-fundo ring-[6px] ring-tinta"
                    >
                      {index + 1}
                    </span>
                    <div className="flex flex-col gap-1.5 pt-0.5 md:gap-2.5 md:pt-0">
                      <span className="text-[13px] font-bold text-superficie">{step.when}</span>
                      <h3 className="text-xl font-extrabold text-fundo">{step.title}</h3>
                      <p className="text-base text-linha">{step.text}</p>
                    </div>
                  </li>
                ))}
              </ol>
            </div>
          </Reveal>
        </section>

        <FaqConversation />

        <section
          aria-labelledby={finalId}
          className="bg-tomate px-5 py-16 text-fundo md:px-8 md:py-24"
        >
          <Reveal className="mx-auto grid max-w-6xl gap-6 md:grid-cols-2 md:grid-rows-[1fr_auto_auto_1fr] md:gap-x-16 md:gap-y-5">
            <div className="flex flex-col gap-5 md:col-start-1 md:row-start-2">
              <h2
                id={finalId}
                className="text-[32px] font-extrabold leading-[1.02] tracking-[-0.03em] text-fundo md:text-[52px]"
              >
                Quanto você combina com a sua próxima casa?
              </h2>
              <p className="max-w-lg text-lg text-fundo">
                Mexa nas respostas e veja a conta mudar. No app, ela roda com cada casa que tem
                vaga.
              </p>
            </div>
            <div className="md:col-start-2 md:row-span-4 md:row-start-1 md:self-center">
              <CompatibilitySimulator />
            </div>
            <Link
              to={paths.cadastro}
              className="nt-press inline-flex min-h-[52px] items-center justify-center gap-2 self-start rounded-full bg-fundo px-7 text-base font-extrabold text-tomate-escuro hover:bg-superficie focus-visible:outline-fundo cursor-pointer select-none md:col-start-1 md:row-start-3"
            >
              Criar conta grátis
              <ArrowRight aria-hidden="true" className="size-5" />
            </Link>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-linha px-5 py-8 md:px-8">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Logo size="sm" showWordmark={false} />
            <p className="text-sm text-legenda">Nosso Teto é projeto acadêmico de TDS, 2026</p>
          </div>
          <nav aria-label="Rodapé" className="flex gap-2">
            <Link
              to={paths.sobre}
              className="nt-press inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-tinta hover:bg-superficie"
            >
              Sobre o projeto
            </Link>
            <Link
              to={paths.entrar}
              className="nt-press inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-tinta hover:bg-superficie"
            >
              Entrar
            </Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
