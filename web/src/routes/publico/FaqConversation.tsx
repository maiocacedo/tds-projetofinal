import { RotateCcw } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { Logo } from '../../components';
import { useReducedMotion } from '../../motion/useReducedMotion';

interface FaqEntry {
  question: string;
  answer: string;
}

/** Dúvidas reais de quem vai dividir casa, com as regras do app. */
const FAQ: FaqEntry[] = [
  {
    question: 'E se eu atrasar uma conta?',
    answer:
      'Ela continua aparecendo para você e para quem divide. Você só deixa de ganhar os pontos daquela conta, ninguém perde nada.',
  },
  {
    question: 'E se alguém marcar a tarefa sem ter feito?',
    answer:
      'Qualquer outro morador pode reabrir na mesma semana. A tarefa volta como atrasada, com o nome de quem reabriu.',
  },
  {
    question: 'E se a tarefa não for feita até domingo?',
    answer:
      'Ela fica atrasada e continua com a mesma pessoa até ser feita. Quem fecha a semana no prazo ganha 20 pontos; ninguém perde ponto.',
  },
  {
    question: 'E se o admin quiser sair da casa?',
    answer:
      'A casa pode ter mais de um admin. Se for o último, ele escolhe quem assume antes de sair, e a casa nunca fica sem alguém para configurar.',
  },
  {
    question: 'E se eu quiser mudar de casa?',
    answer:
      'Dá para pedir vaga em outra casa enquanto você mora. Se aceitarem, a vaga fica reservada por 72 horas para você confirmar ou recusar. Ao confirmar, suas tarefas passam para quem fica.',
  },
  {
    question: 'E se a divisão igual não for justa?',
    answer: 'Proponha outra divisão para aquela despesa. A casa vota antes de valer.',
  },
  {
    question: 'E se eu não conhecer ninguém da casa?',
    answer:
      'Você vê a compatibilidade, as regras e os pontos de quem mora lá antes de pedir. E a casa vê os seus.',
  },
];

/** Como no protótipo, a conversa já abre com a primeira pergunta respondida. */
const INITIAL_ASKED = [0];

/**
 * Bloco "E se…" em formato de conversa (E-landing-final): o visitante escolhe
 * perguntas nos chips e cada pergunta + resposta entra como balões no fim do
 * histórico, na ordem em que foram escolhidas. O histórico tem altura fixa,
 * rola para a última mensagem e é anunciado em `aria-live="polite"`.
 */
export function FaqConversation() {
  const baseId = useId();
  const titleId = `${baseId}-title`;
  const reducedMotion = useReducedMotion();
  const [asked, setAsked] = useState<number[]>(INITIAL_ASKED);
  const logRef = useRef<HTMLDivElement>(null);
  const chipsRef = useRef<HTMLDivElement>(null);
  /** Posição do chip escolhido: o foco passa para o chip que ocupa o lugar dele. */
  const focusSlot = useRef<number | null>(null);

  const remaining = FAQ.map((entry, index) => ({ entry, index })).filter(
    ({ index }) => !asked.includes(index),
  );
  const done = remaining.length === 0;

  useEffect(() => {
    const log = logRef.current;
    if (!log) return;
    const top = log.scrollHeight;
    if (typeof log.scrollTo === 'function') {
      log.scrollTo({ top, behavior: reducedMotion ? 'auto' : 'smooth' });
    } else {
      log.scrollTop = top;
    }
  }, [asked, reducedMotion]);

  useEffect(() => {
    const slot = focusSlot.current;
    if (slot === null) return;
    focusSlot.current = null;
    const buttons = chipsRef.current?.querySelectorAll<HTMLButtonElement>('button');
    if (!buttons || buttons.length === 0) return;
    buttons[Math.min(slot, buttons.length - 1)]?.focus({ preventScroll: true });
  }, [asked]);

  const ask = (index: number, slot: number) => {
    focusSlot.current = slot;
    setAsked((current) => (current.includes(index) ? current : [...current, index]));
  };

  const restart = () => {
    focusSlot.current = 0;
    setAsked(INITIAL_ASKED);
  };

  return (
    <section aria-labelledby={titleId} className="bg-fundo px-5 py-16 md:px-8 md:py-24">
      <div className="mx-auto grid max-w-6xl gap-10 md:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] md:gap-16">
        <div className="flex flex-col gap-4 md:sticky md:top-24 md:self-start">
          <h2
            id={titleId}
            className="text-[32px] font-extrabold leading-[1.05] tracking-[-0.03em] text-tinta md:text-[46px]"
          >
            E se…
          </h2>
          <p className="max-w-md text-base text-texto-suave md:text-lg">
            As dúvidas de quem vai dividir casa pela primeira vez. Toque numa pergunta.
          </p>
        </div>

        <div className="flex flex-col gap-3 rounded-[32px] bg-superficie p-4 md:p-6">
          <div
            ref={logRef}
            role="log"
            aria-live="polite"
            aria-label="Perguntas frequentes"
            tabIndex={0}
            className="flex h-[340px] flex-col gap-3 overflow-y-auto overscroll-contain rounded-2xl py-1 pr-1 md:h-[400px]"
          >
            {asked.map((index) => {
              const entry = FAQ[index];
              if (!entry) return null;
              return (
                <div key={entry.question} className="flex flex-col gap-3">
                  <div className="nt-rise flex justify-end">
                    <p className="max-w-[85%] rounded-[22px_22px_6px_22px] bg-tinta px-4 py-3 text-[15px] font-semibold leading-snug text-fundo md:text-[17px]">
                      {entry.question}
                    </p>
                  </div>
                  <div className="nt-rise flex items-end gap-2.5">
                    <Logo size="sm" showWordmark={false} />
                    <p className="max-w-[82%] rounded-[22px_22px_22px_6px] bg-fundo px-4 py-3 text-[15px] leading-relaxed text-tinta md:text-base">
                      {entry.answer}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>

          <div
            ref={chipsRef}
            className="flex flex-wrap gap-2 border-t border-linha pt-3.5"
          >
            {!done && <p className="w-full text-[13px] text-legenda">Pergunte também</p>}
            {remaining.map(({ entry, index }, slot) => (
              <button
                key={entry.question}
                type="button"
                onClick={() => ask(index, slot)}
                className="nt-press inline-flex min-h-11 items-center rounded-full border-[1.5px] border-linha bg-fundo px-4 py-2 text-left text-sm font-semibold text-tinta hover:bg-linha/40 cursor-pointer motion-reduce:transition-none"
              >
                {entry.question}
              </button>
            ))}
            {done && (
              <button
                type="button"
                onClick={restart}
                className="nt-press inline-flex min-h-11 items-center gap-2 rounded-full bg-tinta px-4 text-sm font-bold text-fundo cursor-pointer motion-reduce:transition-none"
              >
                <RotateCcw aria-hidden="true" className="size-4" />
                Recomeçar a conversa
              </button>
            )}
          </div>
        </div>
      </div>
    </section>
  );
}
