import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft, Check, Paperclip, ShoppingBasket, X } from 'lucide-react';
import { useMemo, useState, type ChangeEvent } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { z } from 'zod';
import {
  computeEqualSplitCents,
  formatBRL,
  fromCents,
  getAmountForUser,
  MAX_ATTACHMENT_BYTES,
  toCents,
  todayIsoDate,
  useCreateExpenseMutation,
  useProposeSplitMutation,
} from '../../api/expenses';
import { useHouseDetailQuery } from '../../api/houses';
import type { ExpensePrefill } from '../../api/types';
import { useSession } from '../../auth/SessionContext';
import {
  Alert,
  Avatar,
  Button,
  Counter,
  Segmented,
  StatusChip,
  Switch,
  useToast,
} from '../../components';
import { buildPath, paths } from '../paths';
import {
  CustomSplitEditor,
  type CustomSplitResult,
} from './CustomSplitEditor';
import {
  formatCentsForInput,
  moneyInputError,
  parseBRLToCents,
} from './moneyInput';

const createExpenseFormSchema = z.object({
  title: z.string().trim().min(1, 'Informe um título para a despesa.'),
  totalAmount: z.string().superRefine((val, ctx) => {
    const message = moneyInputError(val);
    if (message) ctx.addIssue({ code: z.ZodIssueCode.custom, message });
  }),
  dueDate: z.string().min(1, 'Escolha a data de vencimento.'),
  paidById: z.string().min(1, 'Escolha quem pagou.'),
});

type CreateExpenseFormValues = z.infer<typeof createExpenseFormSchema>;
type SplitChoice = 'EQUAL' | 'CUSTOM';

interface SelectedAttachment {
  name: string;
  base64: string;
}

const ACCEPTED_ATTACHMENT_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);
const ATTACHMENT_ACCEPT = Array.from(ACCEPTED_ATTACHMENT_MIME_TYPES).join(',');
const ATTACHMENT_MAX_LABEL = `${MAX_ATTACHMENT_BYTES / (1024 * 1024)} MB`;

function isAcceptedAttachmentType(file: File): boolean {
  if (file.type) {
    return ACCEPTED_ATTACHMENT_MIME_TYPES.has(file.type.toLowerCase());
  }
  return /\.(pdf|png|jpe?g|webp)$/i.test(file.name);
}

/** Lê o arquivo como Base64 puro (sem o prefixo `data:...;base64,`). */
function readFileAsBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      const commaIndex = result.indexOf(',');
      resolve(commaIndex === -1 ? result : result.slice(commaIndex + 1));
    };
    reader.onerror = () =>
      reject(reader.error ?? new Error('Falha ao ler o arquivo.'));
    reader.readAsDataURL(file);
  });
}

/** O Counter aceita fração digitada; dia da recorrência é sempre inteiro 1–31. */
function toRecurringDay(value: number): number {
  return Math.min(31, Math.max(1, Math.round(value)));
}

function extractPrefill(state: unknown): ExpensePrefill | null {
  if (!state || typeof state !== 'object') return null;
  const candidate = state as Partial<ExpensePrefill>;
  if (typeof candidate.title !== 'string' || candidate.title.trim() === '') {
    return null;
  }
  return {
    title: candidate.title,
    itemsSummary:
      typeof candidate.itemsSummary === 'string'
        ? candidate.itemsSummary
        : undefined,
    totalAmount:
      typeof candidate.totalAmount === 'number' &&
      Number.isFinite(candidate.totalAmount)
        ? candidate.totalAmount
        : undefined,
  };
}

export function NovaDespesaPage() {
  const { user } = useSession();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();

  const houseId = user?.houseId ?? '';
  const currentUserId = user?.id ?? '';
  const prefill = useMemo(() => extractPrefill(location.state), [location.state]);

  const houseQuery = useHouseDetailQuery(houseId || undefined);
  const createMutation = useCreateExpenseMutation(houseId);
  const proposeSplitMutation = useProposeSplitMutation(houseId);

  const [recurrenceActive, setRecurrenceActive] = useState(false);
  const [recurringDay, setRecurringDay] = useState(() => {
    const today = todayIsoDate();
    return Number(today.slice(8, 10)) || 5;
  });
  const [splitChoice, setSplitChoice] = useState<SplitChoice>('EQUAL');
  const [customSplit, setCustomSplit] = useState<CustomSplitResult | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [attachment, setAttachment] = useState<SelectedAttachment | null>(null);
  const [attachmentError, setAttachmentError] = useState<string | null>(null);
  const [readingAttachment, setReadingAttachment] = useState(false);

  const form = useForm<CreateExpenseFormValues>({
    resolver: zodResolver(createExpenseFormSchema),
    defaultValues: {
      title: prefill?.title ?? '',
      totalAmount:
        prefill?.totalAmount !== undefined
          ? formatCentsForInput(toCents(prefill.totalAmount))
          : '',
      dueDate: todayIsoDate(),
      paidById: currentUserId,
    },
  });

  const watchedAmount = form.watch('totalAmount');
  const watchedPayerId = form.watch('paidById') || currentUserId;
  const parsedCents = useMemo(
    () => Math.max(0, parseBRLToCents(watchedAmount) ?? 0),
    [watchedAmount],
  );
  const parsedAmount = fromCents(parsedCents);

  const members = useMemo(() => {
    const list = houseQuery.data?.members ?? [];
    if (list.length > 0) return list;
    return user ? [{ id: user.id, name: user.name, isHouseAdmin: user.isHouseAdmin }] : [];
  }, [houseQuery.data?.members, user]);

  const participants = useMemo(
    () => members.map((m) => ({ userId: m.id, name: m.name })),
    [members],
  );

  const equalPreviewCents = useMemo(
    () =>
      computeEqualSplitCents(
        parsedCents,
        members.map((m) => m.id),
        watchedPayerId,
      ),
    [parsedCents, members, watchedPayerId],
  );

  const isSubmitting =
    createMutation.isPending || proposeSplitMutation.isPending;

  const handleAttachmentChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.currentTarget;
    const file = input.files?.[0];
    // Permite escolher o mesmo arquivo de novo depois de um erro.
    input.value = '';
    if (!file) return;

    setAttachmentError(null);
    if (file.size === 0) {
      setAttachmentError(
        'O arquivo selecionado está vazio. Escolha outro comprovante.',
      );
      return;
    }
    if (file.size > MAX_ATTACHMENT_BYTES) {
      setAttachmentError(
        `O comprovante precisa ter até ${ATTACHMENT_MAX_LABEL}. Escolha um arquivo menor.`,
      );
      return;
    }
    if (!isAcceptedAttachmentType(file)) {
      setAttachmentError('Envie o comprovante em PDF ou imagem (JPG, PNG ou WEBP).');
      return;
    }

    setReadingAttachment(true);
    try {
      const base64 = await readFileAsBase64(file);
      setAttachment({ name: file.name, base64 });
    } catch {
      setAttachmentError('Não foi possível ler o arquivo. Tente anexar de novo.');
    } finally {
      setReadingAttachment(false);
    }
  };

  const handleSubmit = form.handleSubmit(async (values) => {
    setSubmitError(null);
    const totalCents = parseBRLToCents(values.totalAmount);
    if (totalCents === null || totalCents <= 0) {
      setSubmitError(moneyInputError(values.totalAmount) ?? 'Confira o valor total.');
      return;
    }
    const totalAmount = fromCents(totalCents);

    if (splitChoice === 'CUSTOM' && (!customSplit || !customSplit.valid)) {
      setSubmitError(
        'A divisão personalizada precisa fechar exatamente o valor total antes de salvar.',
      );
      return;
    }

    let createdId: string;
    try {
      const created = await createMutation.mutateAsync({
        title: values.title,
        totalAmount,
        dueDate: values.dueDate,
        paidById: values.paidById,
        recurrenceActive,
        recurringDay: recurrenceActive ? toRecurringDay(recurringDay) : null,
        attachmentBase64: attachment?.base64,
      });
      createdId = created.id;
    } catch (error) {
      setSubmitError(
        error instanceof Error
          ? error.message
          : 'Não foi possível criar a despesa.',
      );
      return;
    }

    if (splitChoice === 'CUSTOM' && customSplit) {
      try {
        await proposeSplitMutation.mutateAsync({
          expenseId: createdId,
          payload: {
            splitMode: 'AMOUNT',
            splits: customSplit.entries.map((entry) => ({
              userId: entry.userId,
              amountOrPercentage: fromCents(entry.cents),
            })),
          },
        });
        toast.show({
          message: 'Despesa criada e proposta de divisão enviada!',
          tone: 'feito',
        });
      } catch (error) {
        toast.show({
          message:
            error instanceof Error
              ? `Despesa criada com divisão igual, mas a proposta falhou: ${error.message}`
              : 'Despesa criada com divisão igual. Você pode propor a divisão na tela da despesa.',
          tone: 'atrasado',
        });
      }
    } else {
      toast.show({
        message: 'Despesa lançada para a casa!',
        tone: 'feito',
      });
    }

    navigate(buildPath.despesaDetalhe(createdId));
  });

  return (
    <section className="mx-auto max-w-2xl space-y-6">
      <Link
        to={paths.contas}
        className="inline-flex min-h-11 items-center gap-1.5 text-sm font-bold text-texto-suave hover:text-tinta"
      >
        <ArrowLeft aria-hidden="true" className="size-4" />
        Voltar para Contas
      </Link>

      <header className="space-y-1">
        <h1 className="text-[26px] font-extrabold tracking-tight text-tinta sm:text-[30px]">
          Nova despesa
        </h1>
        <p className="text-[15px] text-texto-suave">
          Lance uma conta da casa e escolha quem pagou e como dividir.
        </p>
      </header>

      {prefill && (
        <Alert
          tone="neutro"
          title="Preenchido a partir do Mercado"
          description={
            <span className="inline-flex items-center gap-1.5">
              <ShoppingBasket aria-hidden="true" className="size-4 shrink-0" />
              <span>
                {prefill.itemsSummary
                  ? prefill.itemsSummary
                  : 'Revise o valor total e confirme quem pagou a compra.'}
              </span>
            </span>
          }
        />
      )}

      {submitError && <Alert tone="atrasado" title={submitError} />}

      <form onSubmit={handleSubmit} className="space-y-6">
        <div className="space-y-4 rounded-[28px] border border-linha bg-superficie p-5">
          <div className="space-y-1.5">
            <label
              htmlFor="expense-title"
              className="text-sm font-semibold text-tinta"
            >
              Título da despesa
            </label>
            <input
              id="expense-title"
              type="text"
              placeholder="Ex.: Conta de luz, Compras do mercado..."
              {...form.register('title')}
              className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-[15px] font-medium text-tinta placeholder:text-legenda focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
            />
            {form.formState.errors.title && (
              <p className="text-xs font-semibold text-atrasado-texto">
                {form.formState.errors.title.message}
              </p>
            )}
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-1.5">
              <label
                htmlFor="expense-amount"
                className="text-sm font-semibold text-tinta"
              >
                Valor total (R$)
              </label>
              <input
                id="expense-amount"
                type="text"
                inputMode="decimal"
                placeholder="0,00"
                {...form.register('totalAmount')}
                className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-[15px] font-medium text-tinta placeholder:text-legenda focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
              />
              {form.formState.errors.totalAmount && (
                <p className="text-xs font-semibold text-atrasado-texto">
                  {form.formState.errors.totalAmount.message}
                </p>
              )}
            </div>

            <div className="space-y-1.5">
              <label
                htmlFor="expense-due-date"
                className="text-sm font-semibold text-tinta"
              >
                Data de vencimento
              </label>
              <input
                id="expense-due-date"
                type="date"
                {...form.register('dueDate')}
                className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-[15px] font-medium text-tinta focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
              />
              {form.formState.errors.dueDate && (
                <p className="text-xs font-semibold text-atrasado-texto">
                  {form.formState.errors.dueDate.message}
                </p>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="expense-payer"
              className="text-sm font-semibold text-tinta"
            >
              Quem pagou
            </label>
            <select
              id="expense-payer"
              {...form.register('paidById')}
              className="min-h-11 w-full rounded-xl border border-linha bg-fundo px-3.5 text-[15px] font-medium text-tinta focus:border-tomate focus:outline-none focus:ring-2 focus:ring-tomate/20"
            >
              {members.map((member) => (
                <option key={member.id} value={member.id}>
                  {member.name}
                  {member.id === currentUserId ? ' (você)' : ''}
                </option>
              ))}
            </select>
            <p className="text-xs text-legenda">
              A parcela de quem pagou já nasce quitada e os demais ficam devendo
              para essa pessoa.
            </p>
          </div>

          <div className="space-y-1.5">
            <p className="text-sm font-semibold text-tinta">
              Boleto ou comprovante{' '}
              <span className="font-medium text-legenda">(opcional)</span>
            </p>
            {attachment ? (
              <div className="flex min-h-12 items-center justify-between gap-2 rounded-2xl border-[1.5px] border-feito-texto/40 bg-feito-fundo py-1 pl-3.5 pr-1 text-sm font-bold text-feito-texto">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <Check aria-hidden="true" className="size-4 shrink-0" />
                  <span className="truncate">{attachment.name}</span>
                  <span className="shrink-0">anexado</span>
                </span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => setAttachment(null)}
                  aria-label={`Remover comprovante ${attachment.name}`}
                >
                  <X aria-hidden="true" className="size-4" />
                  Remover
                </Button>
              </div>
            ) : (
              <label
                htmlFor="expense-attachment"
                className="flex min-h-12 cursor-pointer items-center justify-center gap-2 rounded-2xl border-[1.5px] border-dashed border-linha px-3.5 text-sm font-bold text-tinta hover:bg-fundo focus-within:border-tomate focus-within:ring-2 focus-within:ring-tomate/25"
              >
                <Paperclip aria-hidden="true" className="size-4 shrink-0" />
                {readingAttachment ? 'Lendo arquivo...' : 'Anexar boleto ou comprovante'}
                <input
                  id="expense-attachment"
                  type="file"
                  accept={ATTACHMENT_ACCEPT}
                  className="sr-only"
                  disabled={readingAttachment || isSubmitting}
                  aria-describedby="expense-attachment-hint"
                  onChange={(event) => void handleAttachmentChange(event)}
                />
              </label>
            )}
            <p id="expense-attachment-hint" className="text-xs text-legenda">
              PDF ou imagem de no máximo {ATTACHMENT_MAX_LABEL}. A casa toda pode
              baixar na tela da despesa.
            </p>
            {attachmentError && (
              <p role="alert" className="text-xs font-semibold text-atrasado-texto">
                {attachmentError}
              </p>
            )}
          </div>
        </div>

        {/* Recorrência */}
        <div className="space-y-4 rounded-[28px] border border-linha bg-superficie p-5">
          <Switch
            label="Repetir todo mês"
            description="Lança automaticamente uma nova conta igual todo mês no dia escolhido."
            checked={recurrenceActive}
            onCheckedChange={setRecurrenceActive}
          />
          {recurrenceActive && (
            <div className="space-y-1.5">
              <Counter
                label="Dia do mês"
                min={1}
                max={31}
                value={recurringDay}
                onChange={(value) => setRecurringDay(toRecurringDay(value))}
              />
              <p className="text-xs text-legenda">
                Em meses curtos, dias 29 a 31 caem no último dia do mês.
              </p>
            </div>
          )}
        </div>

        {/* Divisão */}
        <div className="space-y-4">
          <div className="space-y-2">
            <h2 className="text-base font-extrabold text-tinta">
              Como dividir
            </h2>
            <Segmented
              aria-label="Tipo de divisão"
              value={splitChoice}
              onChange={setSplitChoice}
              options={[
                { value: 'EQUAL', label: 'Igual' },
                { value: 'CUSTOM', label: 'Personalizada' },
              ]}
            />
          </div>

          {splitChoice === 'EQUAL' ? (
            <div className="space-y-2.5 rounded-[24px] border border-linha bg-superficie p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-legenda">
                Prévia da divisão igual
              </p>
              <ul className="space-y-2">
                {members.map((member) => {
                  const isPayer = member.id === watchedPayerId;
                  return (
                    <li
                      key={member.id}
                      className="flex items-center justify-between gap-2 rounded-2xl bg-fundo px-3.5 py-2.5"
                    >
                      <div className="flex items-center gap-2.5">
                        <Avatar name={member.name} size="sm" />
                        <span className="text-sm font-bold text-tinta">
                          {member.name}
                        </span>
                        {isPayer && (
                          <StatusChip tone="feito">Já quitada</StatusChip>
                        )}
                      </div>
                      <span className="text-sm font-extrabold text-tinta">
                        {formatBRL(
                          fromCents(getAmountForUser(equalPreviewCents, member.id) ?? 0),
                        )}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : (
            <CustomSplitEditor
              totalAmount={parsedAmount}
              participants={participants}
              payerId={watchedPayerId}
              onChange={setCustomSplit}
              disabled={isSubmitting}
            />
          )}
        </div>

        <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
          <Button variant="secondary" asChild>
            <Link to={paths.contas}>Cancelar</Link>
          </Button>
          <Button
            type="submit"
            variant="primary"
            size="lg"
            loading={isSubmitting}
            disabled={readingAttachment}
          >
            {splitChoice === 'CUSTOM'
              ? 'Criar despesa e propor divisão'
              : 'Lançar despesa'}
          </Button>
        </div>
      </form>
    </section>
  );
}
