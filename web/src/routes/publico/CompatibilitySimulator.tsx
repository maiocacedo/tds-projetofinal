import { useId, useState, type ReactNode } from 'react';
import { CompatibilityRing, Segmented, type SegmentedOption } from '../../components';

/** Casa de exemplo dos protótipos (República Jabuticaba). */
const HOUSE = { rent: 850, allowsPets: false, allowsSmokers: false, organization: 4, visitors: 2 };

type Budget = '600' | '850' | '1200';
type YesNo = 'nao' | 'sim';
type Level = '1' | '2' | '3' | '4' | '5';

const BUDGET_OPTIONS: SegmentedOption<Budget>[] = [
  { value: '600', label: 'R$ 600' },
  { value: '850', label: 'R$ 850' },
  { value: '1200', label: 'R$ 1.200' },
];

const YES_NO_OPTIONS: SegmentedOption<YesNo>[] = [
  { value: 'nao', label: 'Não' },
  { value: 'sim', label: 'Sim' },
];

const LEVEL_OPTIONS: SegmentedOption<Level>[] = (['1', '2', '3', '4', '5'] as const).map((value) => ({
  value,
  label: value,
}));

const MAX_PER_CRITERION = 20;
const POINTS_PER_LEVEL = 5;

/** Mesma conta do `CompatibilityCalculator` do backend: 5 critérios × 20 pontos. */
function levelPoints(mine: number, expected: number): number {
  return Math.max(0, MAX_PER_CRITERION - Math.abs(mine - expected) * POINTS_PER_LEVEL);
}

interface CriterionRowProps {
  label: string;
  hint?: string;
  points: number;
  children: ReactNode;
}

function CriterionRow({ label, hint, points, children }: CriterionRowProps) {
  return (
    <li className="flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3">
        <span className="flex flex-col">
          <span className="text-[15px] font-bold text-tinta">{label}</span>
          {hint && <span className="text-[13px] text-legenda">{hint}</span>}
        </span>
        <span className="shrink-0 text-sm font-extrabold text-tinta">
          {points} / {MAX_PER_CRITERION}
        </span>
      </div>
      {children}
    </li>
  );
}

/**
 * Teste de compatibilidade ao vivo contra a República Jabuticaba. O score
 * sempre fecha em múltiplos de 5 (0 a 100) e é anunciado em `aria-live`.
 */
export function CompatibilitySimulator() {
  const titleId = useId();
  const [budget, setBudget] = useState<Budget>('850');
  const [pets, setPets] = useState<YesNo>('nao');
  const [smoker, setSmoker] = useState<YesNo>('nao');
  const [organization, setOrganization] = useState<Level>('4');
  const [visitors, setVisitors] = useState<Level>('4');

  const budgetPts = Number(budget) >= HOUSE.rent ? MAX_PER_CRITERION : 0;
  const petsPts = pets === 'sim' && !HOUSE.allowsPets ? 0 : MAX_PER_CRITERION;
  const smokerPts = smoker === 'sim' && !HOUSE.allowsSmokers ? 0 : MAX_PER_CRITERION;
  const organizationPts = levelPoints(Number(organization), HOUSE.organization);
  const visitorsPts = levelPoints(Number(visitors), HOUSE.visitors);
  const total = budgetPts + petsPts + smokerPts + organizationPts + visitorsPts;

  let verdict = 'Vocês combinam muito. Vale pedir a vaga.';
  if (budgetPts === 0) verdict = 'O aluguel passa do seu orçamento. A casa vai ver isso no seu pedido.';
  else if (petsPts === 0) verdict = 'A Jabuticaba não aceita pets. Tem outras casas que aceitam.';
  else if (smokerPts === 0) verdict = 'Aqui não se fuma. Isso tira 20 pontos.';
  else if (total < 80) verdict = 'Dá para pedir, mas a rotina de vocês é diferente. A casa decide no voto.';

  return (
    <div
      aria-labelledby={titleId}
      role="group"
      className="flex flex-col gap-6 rounded-[32px] border border-linha bg-fundo p-5 shadow-[0_24px_60px_-20px_color-mix(in_oklch,var(--color-tinta)_35%,transparent)] md:p-8"
    >
      <div className="flex items-center gap-4">
        <CompatibilityRing score={total} size="lg" />
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-[13px] font-semibold text-legenda">Teste com uma casa de exemplo</p>
          <p id={titleId} className="text-xl font-extrabold leading-tight text-tinta">
            República Jabuticaba
          </p>
          <p className="text-[13px] text-texto-suave">
            R$ 850 · sem pets · sem cigarro · organizada · sossegada
          </p>
        </div>
      </div>

      <p
        role="status"
        aria-live="polite"
        aria-label="Resultado da simulação"
        className="rounded-[18px] bg-superficie px-4 py-3 text-[15px] text-tinta"
      >
        <strong className="font-extrabold">{total}% de compatibilidade.</strong> {verdict}
      </p>

      <ul className="flex flex-col gap-5">
        <CriterionRow label="Orçamento" hint="Quanto você pode pagar por mês" points={budgetPts}>
          <Segmented aria-label="Orçamento" options={BUDGET_OPTIONS} value={budget} onChange={setBudget} />
        </CriterionRow>
        <CriterionRow label="Tem pet?" points={petsPts}>
          <Segmented aria-label="Tem pet?" options={YES_NO_OPTIONS} value={pets} onChange={setPets} />
        </CriterionRow>
        <CriterionRow label="Fuma?" points={smokerPts}>
          <Segmented aria-label="Fuma?" options={YES_NO_OPTIONS} value={smoker} onChange={setSmoker} />
        </CriterionRow>
        <CriterionRow label="Organização" hint="1 bagunça, 5 tudo no lugar" points={organizationPts}>
          <Segmented
            aria-label="Organização"
            options={LEVEL_OPTIONS}
            value={organization}
            onChange={setOrganization}
          />
        </CriterionRow>
        <CriterionRow label="Visitas" hint="1 refúgio, 5 sempre tem gente" points={visitorsPts}>
          <Segmented aria-label="Visitas" options={LEVEL_OPTIONS} value={visitors} onChange={setVisitors} />
        </CriterionRow>
      </ul>
    </div>
  );
}
