import {
  ArrowRight,
  Cookie,
  EyeOff,
  KeyRound,
  Lock,
  UserCheck,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import {
  Alert,
  Avatar,
  Button,
  ChecklistItem,
  CompatibilityRing,
  Counter,
  Logo,
  Segmented,
  StatusChip,
  Switch,
  type SegmentedOption,
} from '../../components';
import { useScrollReveal } from '../../motion/useScrollReveal';
import { paths } from '../paths';
import { PublicHeader } from './PublicHeader';

/** A cor vem da seção: tinta por padrão, fundo na seção escura. */
const SECTION_TITLE = 'text-[30px] font-extrabold leading-[1.05] tracking-[-0.03em] md:text-[44px]';
const KICKER = 'text-sm font-bold uppercase tracking-[0.08em] text-tomate-escuro';
/** Sobre tinta o tomate-escuro não passa (2,6:1); o claro "linha" dá 13,3:1. */
const KICKER_ON_DARK = 'text-sm font-bold uppercase tracking-[0.08em] text-linha';

function Reveal({ children, className = '' }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const reveal = useScrollReveal(ref);
  return (
    <div ref={ref} className={[reveal.className, className].filter(Boolean).join(' ')}>
      {children}
    </div>
  );
}

/** Mesmas regras do `CompatibilityCalculator` (5 critérios × 20 pontos). */
const CRITERIA = [
  { name: 'Orçamento', how: 'Pontua inteiro se o aluguel cabe no que você disse que pode pagar.' },
  { name: 'Pets', how: 'Perde os 20 pontos só se você tem pet e a casa não aceita.' },
  { name: 'Cigarro', how: 'Perde os 20 pontos só se você fuma e a casa não aceita.' },
  {
    name: 'Organização',
    how: 'Escala de 1 a 5. Cada nível de diferença para o que a casa espera tira 5 pontos.',
  },
  { name: 'Visitas', how: 'Mesma escala e mesma conta: cada nível de diferença tira 5 pontos.' },
];

const PRIVACY: Array<{ icon: LucideIcon; title: string; text: string }> = [
  {
    icon: EyeOff,
    title: 'Seu perfil só aparece para quem você escolher',
    text: 'Os moradores veem sua ficha quando você pede vaga na casa deles. Fora isso, ninguém navega pelos perfis.',
  },
  {
    icon: Lock,
    title: 'Bio e alergias ficam cifradas',
    text: 'São guardadas com criptografia AES-GCM no banco, com uma chave que fica fora dele.',
  },
  {
    icon: KeyRound,
    title: 'Senha nunca é guardada como texto',
    text: 'Ela vira um hash antes de salvar. Nem nós conseguimos ver sua senha.',
  },
  {
    icon: Cookie,
    title: 'Sessão segura',
    text: 'O login usa OAuth 2 com tokens de curta duração. A renovação fica num cookie HttpOnly, que o JavaScript da página não lê.',
  },
  {
    icon: UserCheck,
    title: 'Permissões granulares',
    text: 'Cada parte do app (contas, tarefas, mercado, casa) pede a sua própria permissão, e o servidor confere essa permissão em todo pedido.',
  },
];

const SWATCHES = [
  { name: 'Tomate', role: 'Ação principal, o que é seu e o que pede atenção agora.', value: '#c9402a', className: 'bg-tomate text-fundo' },
  { name: 'Tinta', role: 'Texto e botões secundários.', value: 'oklch(0.22 0.03 35)', className: 'bg-tinta text-fundo' },
  { name: 'Superfície', role: 'Blocos, listas e trilhos.', value: 'oklch(0.965 0.015 33)', className: 'bg-superficie text-tinta' },
  { name: 'Branco', role: 'Fundo de tudo. Sem bege.', value: 'oklch(1 0 0)', className: 'border border-linha bg-fundo text-tinta' },
];

const STATES = [
  { label: 'Atrasado', use: 'Tarefa que passou do domingo.', className: 'bg-atrasado-fundo text-atrasado-texto' },
  { label: 'Vence logo', use: 'Conta perto do vencimento.', className: 'bg-vence-logo-fundo text-vence-logo-texto' },
  { label: 'Feito', use: 'Pago, comprado, concluído.', className: 'bg-feito-fundo text-feito-texto' },
  { label: 'Pontos', use: 'Só somam. Nunca vermelhos.', className: 'border border-pontos-borda bg-pontos-fundo text-pontos-texto' },
];

const DESIGN_RULES = [
  { title: 'Pílulas e cantos generosos', text: 'Botões redondos, blocos com 18 a 28 px de raio. Nada de quina viva.' },
  {
    title: 'Movimento com propósito',
    text: 'Seleções em geleia, seções que montam no scroll, abas que deslizam. Quem pede menos movimento no sistema recebe trocas diretas.',
  },
  { title: 'Contraste que se lê no sol', text: 'Texto com contraste mínimo de 4,5:1, alvos de toque com 44 px ou mais.' },
];

const STACK = ['React', 'TypeScript', 'Vite', 'Tailwind', 'Java 17', 'Spring Boot', 'MySQL', 'OAuth 2'];

type Period = 'dia' | 'semana' | 'mes';
const PERIOD_OPTIONS: SegmentedOption<Period>[] = [
  { value: 'dia', label: 'Dia' },
  { value: 'semana', label: 'Semana' },
  { value: 'mes', label: 'Mês' },
];

/** Amostra viva do design system com os componentes reais do app. */
function DesignSample() {
  const [period, setPeriod] = useState<Period>('semana');
  const [notify, setNotify] = useState(false);
  const [vagas, setVagas] = useState(1);
  const [louca, setLouca] = useState(false);
  const [paid, setPaid] = useState(false);
  const paidConfirmationRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (paid) {
      paidConfirmationRef.current?.focus();
    }
  }, [paid]);

  return (
    <div className="grid gap-4 md:grid-cols-2">
      <div className="flex flex-col gap-4 rounded-[28px] border border-linha bg-fundo p-6">
        <p className="text-sm font-bold text-tinta">Componentes</p>
        <div className="flex flex-wrap gap-3">
          <Button>Ação principal</Button>
          <Button variant="secondary">Secundária</Button>
        </div>
        <div className="flex flex-col gap-2">
          <p className="text-[13px] text-legenda">Seleção com efeito geleia · toque para testar</p>
          <Segmented aria-label="Período" options={PERIOD_OPTIONS} value={period} onChange={setPeriod} />
        </div>
        <div className="flex flex-wrap gap-2">
          <StatusChip tone="feito">pagou</StatusChip>
          <StatusChip tone="vence-logo">falta</StatusChip>
          <StatusChip tone="atrasado">atrasada</StatusChip>
          <StatusChip tone="pontos">+20 pts</StatusChip>
        </div>
      </div>
      <div className="flex flex-col gap-4 rounded-[28px] border border-linha bg-fundo p-6">
        {paid ? (
          <div
            ref={paidConfirmationRef}
            tabIndex={-1}
            className="rounded-[18px] focus-visible:outline-offset-2"
          >
            <Alert tone="feito" title="Luz paga em dia" description="+10 pontos para você" />
          </div>
        ) : (
          <Alert
            tone="vence-logo"
            title="Luz vence em 2 dias"
            description="R$ 62,40 para cada"
            action={{ label: 'Paguei', onClick: () => setPaid(true) }}
          />
        )}
        <ChecklistItem
          checked={louca}
          onCheckedChange={setLouca}
          label="Lavar a louça"
          meta="Ana · até domingo"
        />
        <div className="rounded-[18px] bg-superficie px-4 py-2">
          <Switch
            checked={notify}
            onCheckedChange={setNotify}
            label="Avisar quando a conta vencer"
            description="Um aviso dois dias antes"
          />
        </div>
        <Counter label="Vagas" value={vagas} onChange={setVagas} min={1} max={10} />
      </div>
    </div>
  );
}

/** Sobre (E-sobre): o projeto, a conta da compatibilidade, privacidade e o design system. */
export function SobrePage() {
  const ids = useId();
  const titleId = `${ids}-title`;
  const compatId = `${ids}-compat`;
  const privacyId = `${ids}-privacy`;
  const designId = `${ids}-design`;
  const projectId = `${ids}-project`;

  return (
    <div className="min-h-screen bg-fundo text-tinta">
      <PublicHeader />

      <main>
        <section aria-labelledby={titleId} className="px-5 pb-12 pt-10 md:px-8 md:pb-16 md:pt-16">
          <div className="nt-rise mx-auto flex max-w-4xl flex-col gap-6">
            <h1 id={titleId} className="flex flex-col gap-3">
              <span className={KICKER}>Sobre o Nosso Teto</span>
              <span className="text-[38px] font-extrabold leading-[1.03] tracking-[-0.035em] text-tinta md:text-[60px]">
                O caderninho da república, só que ninguém perde.
              </span>
            </h1>
            <p className="max-w-2xl text-lg text-texto-suave md:text-xl">
              O Nosso Teto nasceu de uma pergunta simples: por que dividir casa ainda depende de
              grupo de mensagens, planilha esquecida e papel na geladeira?
            </p>
            <nav aria-label="Nesta página" className="flex flex-wrap gap-2">
              {[
                ['#compatibilidade', 'Compatibilidade'],
                ['#seus-dados', 'Seus dados'],
                ['#design', 'Design'],
                ['#o-projeto', 'O projeto'],
              ].map(([href, label]) => (
                <a
                  key={href}
                  href={href}
                  className="nt-press inline-flex min-h-11 items-center rounded-full bg-superficie px-4 text-sm font-bold text-tinta hover:bg-linha"
                >
                  {label}
                </a>
              ))}
            </nav>
          </div>
        </section>

        <section className="px-5 pb-16 md:px-8 md:pb-24" aria-label="Como funciona">
          <div className="mx-auto grid max-w-4xl gap-4 md:grid-cols-2">
            <div className="flex flex-col gap-2 rounded-[28px] bg-superficie p-6">
              <h2 className="text-xl font-extrabold text-tinta">Antes de entrar</h2>
              <p className="text-[15px] text-texto-suave">
                Quem procura vaga preenche uma ficha de hábitos. Cada casa com vaga mostra a
                compatibilidade com essa ficha, e os moradores votam no pedido. A casa escolhe a
                regra: maioria ou unanimidade.
              </p>
            </div>
            <div className="flex flex-col gap-2 rounded-[28px] bg-superficie p-6">
              <h2 className="text-xl font-extrabold text-tinta">Depois de entrar</h2>
              <p className="text-[15px] text-texto-suave">
                Contas divididas com comprovante, tarefas que giram toda semana e uma lista de
                mercado compartilhada. Quem faz a sua parte em dia ganha pontos.
              </p>
            </div>
          </div>
        </section>

        <section
          id="compatibilidade"
          aria-labelledby={compatId}
          className="scroll-mt-20 bg-tinta px-5 py-16 text-fundo md:px-8 md:py-24"
        >
          <Reveal className="mx-auto flex max-w-4xl flex-col gap-8">
            <div className="flex flex-col gap-3">
              <p className={KICKER_ON_DARK}>Compatibilidade</p>
              <h2 id={compatId} className={SECTION_TITLE}>
                Como a compatibilidade é calculada
              </h2>
              <p className="max-w-2xl text-lg text-linha">
                São cinco critérios, cada um vale até 20 pontos. A conta é a mesma para todo mundo
                e aparece igual para você e para a casa.
              </p>
            </div>
            <div className="flex flex-col gap-4 md:flex-row md:items-start">
              <div className="flex shrink-0 flex-col rounded-[28px] bg-tomate p-6 text-fundo md:w-48">
                <span className="text-[56px] font-extrabold leading-none tracking-tight">100</span>
                <span className="text-sm font-semibold">pontos no máximo, sempre em passos de 5</span>
              </div>
              <div className="min-w-0 flex-1 overflow-x-auto">
                <table aria-labelledby={compatId} className="w-full border-collapse text-left text-[15px]">
                  <thead>
                    <tr className="border-b border-texto-suave text-[13px] text-linha">
                      <th scope="col" className="px-5 py-3 font-bold">
                        Critério
                      </th>
                      <th scope="col" className="px-5 py-3 font-bold">
                        Como pontua
                      </th>
                      <th scope="col" className="px-5 py-3 text-right font-bold">
                        Máx.
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {CRITERIA.map((criterion) => (
                      <tr key={criterion.name} className="border-b border-texto-suave last:border-b-0">
                        <th scope="row" className="px-5 py-4 align-top font-extrabold text-fundo">
                          {criterion.name}
                        </th>
                        <td className="px-5 py-4 text-linha">{criterion.how}</td>
                        <td className="px-5 py-4 text-right align-top font-extrabold text-fundo">20</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </Reveal>
        </section>

        <section
          id="seus-dados"
          aria-labelledby={privacyId}
          className="scroll-mt-20 px-5 py-16 md:px-8 md:py-24"
        >
          <Reveal className="mx-auto grid max-w-4xl gap-10 md:grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)]">
            <div className="flex flex-col gap-5">
              <h2 id={privacyId} className={SECTION_TITLE}>
                Seus dados
              </h2>
              <div className="flex flex-col gap-4 rounded-[28px] border border-linha p-5">
                <p className="text-[13px] font-bold text-legenda">Como a casa vê a sua ficha</p>
                <div className="flex items-center gap-3">
                  <Avatar name="Ana Souza" />
                  <div className="flex flex-col gap-1">
                    <span className="font-extrabold text-tinta">Ana Souza</span>
                    <CompatibilityRing score={null} />
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <StatusChip>Até R$ 850</StatusChip>
                  <StatusChip>Sem pet</StatusChip>
                  <StatusChip>Organização 4/5</StatusChip>
                  <StatusChip tone="feito">
                    <Lock aria-hidden="true" className="size-3" />
                    Bio e alergias cifradas
                  </StatusChip>
                </div>
              </div>
            </div>
            <ul className="flex flex-col gap-4">
              {PRIVACY.map(({ icon: Icon, title, text }) => (
                <li key={title} className="flex gap-4">
                  <span
                    aria-hidden="true"
                    className="inline-flex size-11 shrink-0 items-center justify-center rounded-full bg-superficie text-tomate-escuro"
                  >
                    <Icon className="size-5" />
                  </span>
                  <div className="flex flex-col gap-1">
                    <h3 className="text-lg font-extrabold text-tinta">{title}</h3>
                    <p className="text-[15px] text-texto-suave">{text}</p>
                  </div>
                </li>
              ))}
            </ul>
          </Reveal>
        </section>

        <section
          id="design"
          aria-labelledby={designId}
          className="scroll-mt-20 bg-fundo px-5 py-16 md:px-8 md:py-24"
        >
          <Reveal className="mx-auto flex max-w-5xl flex-col gap-10">
            <div className="flex flex-col gap-3">
              <p className={KICKER}>Design</p>
              <h2 id={designId} className={SECTION_TITLE}>
                O jeito do Nosso Teto
              </h2>
              <p className="max-w-2xl text-lg text-texto-suave">
                O design system do app: cada cor tem uma função e nenhuma aparece só para enfeitar.
                O tomate marca o que é seu e o que pede ação; as cores de estado dizem, de longe, o
                que está atrasado, vencendo ou feito.
              </p>
            </div>

            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {SWATCHES.map((swatch) => (
                <li
                  key={swatch.name}
                  className={`flex min-h-[150px] flex-col gap-1 rounded-[22px] p-5 ${swatch.className}`}
                >
                  <span className="text-lg font-extrabold">{swatch.name}</span>
                  <span className="text-[13px]">{swatch.role}</span>
                  <code className="mt-auto text-xs font-semibold">{swatch.value}</code>
                </li>
              ))}
            </ul>

            <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              {STATES.map((state) => (
                <li key={state.label} className={`flex flex-col gap-1 rounded-[18px] px-4 py-3.5 ${state.className}`}>
                  <span className="font-extrabold">{state.label}</span>
                  <span className="text-[13px]">{state.use}</span>
                </li>
              ))}
            </ul>

            <div className="grid gap-4 rounded-[28px] border border-linha bg-fundo p-6 md:grid-cols-[auto_minmax(0,1fr)] md:items-center md:gap-10">
              <div className="flex items-center gap-4">
                <span aria-hidden="true" className="text-[88px] font-extrabold leading-none tracking-tight text-tinta">
                  Aa
                </span>
                <div className="flex flex-col text-sm text-tinta">
                  <span className="font-normal">Regular 400</span>
                  <span className="font-semibold">Seminegrito 600</span>
                  <span className="font-extrabold">Extranegrito 800</span>
                </div>
              </div>
              <div className="flex flex-col gap-1.5">
                <p className="text-[13px] font-bold text-legenda">Tipografia · Bricolage Grotesque</p>
                <p className="text-[28px] font-extrabold leading-tight text-tinta">Bom dia, Ana</p>
                <p className="text-lg font-bold text-tinta">Pra você esta semana</p>
                <p className="text-base text-texto-suave">
                  Texto de leitura em 16 px, com linhas curtas e contraste alto.
                </p>
                <p className="text-[13px] text-legenda">Legenda em 13 px · vence 28/11</p>
              </div>
            </div>

            <DesignSample />

            <ul className="grid gap-4 md:grid-cols-3">
              {DESIGN_RULES.map((rule) => (
                <li key={rule.title} className="flex flex-col gap-1.5 rounded-[22px] border border-linha bg-fundo p-5">
                  <h3 className="text-lg font-extrabold text-tinta">{rule.title}</h3>
                  <p className="text-[15px] text-texto-suave">{rule.text}</p>
                </li>
              ))}
            </ul>
          </Reveal>
        </section>

        <section
          id="o-projeto"
          aria-labelledby={projectId}
          className="scroll-mt-20 px-5 py-16 md:px-8 md:py-24"
        >
          <Reveal className="mx-auto flex max-w-4xl flex-col gap-6">
            <h2 id={projectId} className={SECTION_TITLE}>
              O projeto
            </h2>
            <p className="max-w-2xl text-lg text-texto-suave">
              Trabalho final da disciplina de Tópicos em Desenvolvimento de Sistemas, 2026. Feito
              por Caio Macedo; o código está no GitHub.
            </p>
            <ul aria-label="Tecnologias" className="flex flex-wrap gap-2">
              {STACK.map((tech) => (
                <li key={tech}>
                  <StatusChip className="px-3 py-1 text-[13px]">{tech}</StatusChip>
                </li>
              ))}
            </ul>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Button asChild size="lg">
                <Link to={paths.cadastro}>
                  Criar conta grátis
                  <ArrowRight aria-hidden="true" className="size-5" />
                </Link>
              </Button>
            </div>
          </Reveal>
        </section>
      </main>

      <footer className="border-t border-linha px-5 py-8 md:px-8">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <Logo size="sm" showWordmark={false} />
            <p className="text-sm text-legenda">Nosso Teto é projeto acadêmico de TDS, 2026</p>
          </div>
          <nav aria-label="Rodapé" className="flex gap-2">
            <Link
              to={paths.landing}
              className="nt-press inline-flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-tinta hover:bg-superficie"
            >
              Início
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
