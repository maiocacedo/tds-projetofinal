import { Scale, UserMinus } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  computeEqualSplitCents,
  convertBpsToCents,
  createAmountsByUser,
  formatBRL,
  fromCents,
  getAmountForUser,
  toCents,
  withAmountForUser,
  type AmountsByUser,
  type ProposeSplitPayload,
  type SplitMode,
} from '../../api/expenses';
import {
  Alert,
  Avatar,
  Button,
  Counter,
  Segmented,
  StatusChip,
} from '../../components';

export interface SplitParticipant {
  userId: string;
  name: string;
}

export interface ComputedSplitEntry {
  userId: string;
  cents: number;
  amount: number;
}

export interface CustomSplitResult {
  valid: boolean;
  mode: SplitMode;
  entries: ComputedSplitEntry[];
  differenceCents: number;
}

export interface CustomSplitEditorProps {
  totalAmount: number;
  participants: SplitParticipant[];
  payerId: string | null;
  /** Valores iniciais em reais por `userId` (lidos só como propriedades próprias). */
  initialAmounts?: Readonly<AmountsByUser>;
  onChange?: (result: CustomSplitResult) => void;
  onSubmit?: (payload: ProposeSplitPayload) => void | Promise<void>;
  submitLabel?: string;
  submitting?: boolean;
  disabled?: boolean;
}

function buildInitialCents(
  totalCents: number,
  participants: SplitParticipant[],
  payerId: string | null,
  initialAmounts?: Readonly<AmountsByUser>,
): AmountsByUser {
  if (initialAmounts) {
    return createAmountsByUser(
      participants.map((p) => [
        p.userId,
        Math.max(0, toCents(getAmountForUser(initialAmounts, p.userId) ?? 0)),
      ]),
    );
  }
  return computeEqualSplitCents(
    totalCents,
    participants.map((p) => p.userId),
    payerId,
  );
}

function centsToBps(
  centsByUser: Readonly<AmountsByUser>,
  memberIds: readonly string[],
  totalCents: number,
  payerId: string | null,
): AmountsByUser {
  if (memberIds.length === 0) return createAmountsByUser();
  if (totalCents <= 0) {
    return computeEqualSplitCents(10_000, memberIds, payerId);
  }
  const map = createAmountsByUser();
  let sumBps = 0;
  let sumCents = 0;
  for (const id of memberIds) {
    const c = Math.max(0, getAmountForUser(centsByUser, id) ?? 0);
    sumCents += c;
    const bps = c === 0 ? 0 : Math.floor((c * 10_000) / totalCents);
    map[id] = bps;
    sumBps += bps;
  }
  if (sumCents === totalCents && sumBps !== 10_000) {
    const diff = 10_000 - sumBps;
    const activeIds = memberIds.filter(
      (id) => (getAmountForUser(map, id) ?? 0) > 0,
    );
    const target =
      payerId && activeIds.includes(payerId) ? payerId : activeIds[0];
    if (target) {
      map[target] = Math.max(0, (getAmountForUser(map, target) ?? 0) + diff);
    }
  }
  return map;
}

export function CustomSplitEditor({
  totalAmount,
  participants,
  payerId,
  initialAmounts,
  onChange,
  onSubmit,
  submitLabel = 'Enviar proposta de divisão',
  submitting = false,
  disabled = false,
}: CustomSplitEditorProps) {
  const totalCents = Math.max(0, toCents(Number.isFinite(totalAmount) ? totalAmount : 0));
  const memberIds = useMemo(
    () => participants.map((p) => p.userId),
    [participants],
  );
  const memberKey = memberIds.join('|');

  const [mode, setMode] = useState<SplitMode>('AMOUNT');
  const [centsByUser, setCentsByUser] = useState<AmountsByUser>(() =>
    buildInitialCents(totalCents, participants, payerId, initialAmounts),
  );
  const [bpsByUser, setBpsByUser] = useState<AmountsByUser>(() =>
    centsToBps(
      buildInitialCents(totalCents, participants, payerId, initialAmounts),
      memberIds,
      totalCents,
      payerId,
    ),
  );

  const hasManualEditsRef = useRef(false);
  const prevMemberKeyRef = useRef(memberKey);
  const prevTotalCentsRef = useRef(totalCents);
  const prevPayerIdRef = useRef(payerId);

  useEffect(() => {
    const memberChanged = prevMemberKeyRef.current !== memberKey;
    const totalChanged = prevTotalCentsRef.current !== totalCents;
    const payerChanged = prevPayerIdRef.current !== payerId;

    if (!memberChanged && !totalChanged && !payerChanged) return;

    const prevTotalCents = prevTotalCentsRef.current;
    prevMemberKeyRef.current = memberKey;
    prevTotalCentsRef.current = totalCents;
    prevPayerIdRef.current = payerId;

    if (memberChanged) {
      hasManualEditsRef.current = false;
      const nextCents = buildInitialCents(
        totalCents,
        participants,
        payerId,
        initialAmounts,
      );
      setCentsByUser(nextCents);
      setBpsByUser(centsToBps(nextCents, memberIds, totalCents, payerId));
      return;
    }

    const shouldAutoSync =
      (!hasManualEditsRef.current && !initialAmounts) ||
      (totalChanged &&
        prevTotalCents === 0 &&
        totalCents > 0 &&
        memberIds.every((uid) => (getAmountForUser(centsByUser, uid) ?? 0) === 0));

    if (shouldAutoSync) {
      const nextCents = computeEqualSplitCents(totalCents, memberIds, payerId);
      setCentsByUser(nextCents);
      if (!hasManualEditsRef.current) {
        setBpsByUser(centsToBps(nextCents, memberIds, totalCents, payerId));
      }
    }
  }, [
    memberKey,
    totalCents,
    participants,
    payerId,
    initialAmounts,
    memberIds,
    centsByUser,
  ]);

  const resolvedCentsByUser = useMemo(() => {
    if (mode === 'PERCENTAGE') {
      return convertBpsToCents(totalCents, memberIds, bpsByUser, payerId);
    }
    return centsByUser;
  }, [mode, totalCents, memberIds, bpsByUser, payerId, centsByUser]);

  const entries: ComputedSplitEntry[] = useMemo(
    () =>
      memberIds.map((userId) => {
        const cents = Math.max(0, getAmountForUser(resolvedCentsByUser, userId) ?? 0);
        return { userId, cents, amount: fromCents(cents) };
      }),
    [memberIds, resolvedCentsByUser],
  );

  const allocatedCents = useMemo(
    () => entries.reduce((sum, item) => sum + item.cents, 0),
    [entries],
  );
  const allocatedBps = useMemo(
    () =>
      memberIds.reduce(
        (sum, id) => sum + Math.max(0, getAmountForUser(bpsByUser, id) ?? 0),
        0,
      ),
    [memberIds, bpsByUser],
  );

  const differenceCents = totalCents - allocatedCents;
  const differenceBps = 10_000 - allocatedBps;
  const valid =
    totalCents > 0 &&
    participants.length > 0 &&
    (mode === 'PERCENTAGE'
      ? differenceBps === 0 && differenceCents === 0
      : differenceCents === 0);

  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  useEffect(() => {
    onChangeRef.current?.({ valid, mode, entries, differenceCents });
  }, [valid, mode, entries, differenceCents]);

  const handleModeChange = (nextMode: SplitMode) => {
    if (nextMode === mode) return;
    if (nextMode === 'PERCENTAGE') {
      setBpsByUser(centsToBps(centsByUser, memberIds, totalCents, payerId));
    } else {
      setCentsByUser(convertBpsToCents(totalCents, memberIds, bpsByUser, payerId));
    }
    setMode(nextMode);
  };

  const handleAmountChange = (userId: string, nextValue: number) => {
    hasManualEditsRef.current = true;
    const safeCents = Math.max(0, toCents(nextValue));
    setCentsByUser((prev) => withAmountForUser(prev, userId, safeCents));
  };

  const handlePercentageChange = (userId: string, nextValue: number) => {
    hasManualEditsRef.current = true;
    const safeBps = Math.max(0, Math.min(10_000, Math.round(nextValue * 100)));
    setBpsByUser((prev) => withAmountForUser(prev, userId, safeBps));
  };

  const handleExclude = (userId: string) => {
    hasManualEditsRef.current = true;
    if (mode === 'PERCENTAGE') {
      setBpsByUser((prev) => withAmountForUser(prev, userId, 0));
    } else {
      setCentsByUser((prev) => withAmountForUser(prev, userId, 0));
    }
  };

  const handleEqualize = () => {
    hasManualEditsRef.current = false;
    const equalCents = computeEqualSplitCents(totalCents, memberIds, payerId);
    setCentsByUser(equalCents);
    setBpsByUser(computeEqualSplitCents(10_000, memberIds, payerId));
  };

  const handleCloseOnPayer = () => {
    hasManualEditsRef.current = true;
    const target =
      payerId && memberIds.includes(payerId) ? payerId : memberIds[0];
    if (!target) return;
    if (mode === 'PERCENTAGE') {
      setBpsByUser((prev) =>
        withAmountForUser(
          prev,
          target,
          Math.max(0, (getAmountForUser(prev, target) ?? 0) + differenceBps),
        ),
      );
    } else {
      setCentsByUser((prev) =>
        withAmountForUser(
          prev,
          target,
          Math.max(0, (getAmountForUser(prev, target) ?? 0) + differenceCents),
        ),
      );
    }
  };

  const handleSubmit = async () => {
    if (!valid || !onSubmit) return;
    // Converte % em R$ com aritmética em centavos inteiros fechando o resto no pagador.
    await onSubmit({
      splitMode: 'AMOUNT',
      splits: entries.map((entry) => ({
        userId: entry.userId,
        amountOrPercentage: fromCents(entry.cents),
      })),
    });
  };

  const canCloseOnPayer =
    !valid &&
    totalCents > 0 &&
    Boolean(payerId && memberIds.includes(payerId)) &&
    (mode === 'PERCENTAGE'
      ? (getAmountForUser(bpsByUser, payerId as string) ?? 0) + differenceBps >= 0
      : (getAmountForUser(centsByUser, payerId as string) ?? 0) + differenceCents >= 0);

  return (
    <div className="space-y-4 rounded-[24px] border border-linha bg-superficie p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h3 className="text-base font-extrabold text-tinta">
            Divisão personalizada
          </h3>
          <p className="text-xs font-medium text-legenda">
            Defina em reais ou porcentagem. Quem ficar com 0 sai desta conta.
          </p>
        </div>
        <div className="w-full sm:w-52">
          <Segmented
            aria-label="Modo de divisão"
            value={mode}
            onChange={handleModeChange}
            disabled={disabled || submitting}
            options={[
              { value: 'AMOUNT', label: 'Em R$' },
              { value: 'PERCENTAGE', label: 'Em %' },
            ]}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Button
          variant="ghost"
          size="sm"
          disabled={disabled || submitting}
          onClick={handleEqualize}
        >
          <Scale aria-hidden="true" className="size-4" />
          Dividir igualmente
        </Button>
        {canCloseOnPayer && (
          <Button
            variant="secondary"
            size="sm"
            disabled={disabled || submitting}
            onClick={handleCloseOnPayer}
          >
            Fechar diferença no pagador
          </Button>
        )}
      </div>

      <ul className="space-y-3">
        {participants.map((participant) => {
          const isPayer = participant.userId === payerId;
          const entryCents =
            getAmountForUser(resolvedCentsByUser, participant.userId) ?? 0;
          const pctValue =
            (getAmountForUser(bpsByUser, participant.userId) ?? 0) / 100;
          const isExcluded =
            mode === 'PERCENTAGE' ? pctValue === 0 : entryCents === 0;

          return (
            <li
              key={participant.userId}
              className="flex flex-col gap-3 rounded-[18px] border border-linha bg-fundo p-3.5 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 items-center gap-3">
                <Avatar name={participant.name} size="sm" />
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate text-[15px] font-bold text-tinta">
                      {participant.name}
                    </span>
                    {isPayer && <StatusChip tone="pontos">Pagou</StatusChip>}
                    {isExcluded && (
                      <StatusChip tone="neutro">Fora desta conta</StatusChip>
                    )}
                  </div>
                  {mode === 'PERCENTAGE' && (
                    <p className="text-xs font-semibold text-texto-suave">
                      Equivale a {formatBRL(fromCents(entryCents))}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-end justify-between gap-2 sm:justify-end">
                {mode === 'AMOUNT' ? (
                  <Counter
                    label={`Parte de ${participant.name}`}
                    value={fromCents(
                      getAmountForUser(centsByUser, participant.userId) ?? 0,
                    )}
                    onChange={(val) => handleAmountChange(participant.userId, val)}
                    min={0}
                    step={0.5}
                    suffix="R$"
                    disabled={disabled || submitting}
                  />
                ) : (
                  <Counter
                    label={`Porcentagem de ${participant.name}`}
                    value={pctValue}
                    onChange={(val) =>
                      handlePercentageChange(participant.userId, val)
                    }
                    min={0}
                    max={100}
                    step={1}
                    suffix="%"
                    disabled={disabled || submitting}
                  />
                )}

                <Button
                  variant="ghost"
                  size="sm"
                  disabled={disabled || submitting || isExcluded}
                  onClick={() => handleExclude(participant.userId)}
                  aria-label={`Tirar ${participant.name} da conta`}
                >
                  <UserMinus aria-hidden="true" className="size-4" />
                  Tirar da conta
                </Button>
              </div>
            </li>
          );
        })}
      </ul>

      {valid ? (
        <Alert
          tone="feito"
          title={`Soma fechada: ${formatBRL(fromCents(totalCents))}`}
          description={
            mode === 'PERCENTAGE'
              ? '100% distribuídos. Eventuais centavos de arredondamento ficam com quem pagou.'
              : 'Os valores fecham exatamente o total da despesa.'
          }
        />
      ) : (
        <Alert
          tone={
            (mode === 'PERCENTAGE' ? differenceBps : differenceCents) < 0
              ? 'atrasado'
              : 'vence-logo'
          }
          title={
            totalCents <= 0
              ? 'Informe um valor total maior que zero'
              : mode === 'PERCENTAGE'
                ? differenceBps > 0
                  ? `Faltam ${(differenceBps / 100).toFixed(2).replace('.', ',')}% para completar 100%`
                  : `Passou ${(Math.abs(differenceBps) / 100).toFixed(2).replace('.', ',')}% do total de 100%`
                : differenceCents > 0
                  ? `Faltam ${formatBRL(fromCents(differenceCents))} para fechar ${formatBRL(fromCents(totalCents))}`
                  : `Passou ${formatBRL(fromCents(Math.abs(differenceCents)))} do total de ${formatBRL(fromCents(totalCents))}`
          }
          description="Ajuste os valores até a soma fechar exatamente o total."
        />
      )}

      {onSubmit && (
        <div className="flex justify-end">
          <Button
            variant="primary"
            disabled={!valid || disabled}
            loading={submitting}
            onClick={() => void handleSubmit()}
          >
            {submitLabel}
          </Button>
        </div>
      )}
    </div>
  );
}
