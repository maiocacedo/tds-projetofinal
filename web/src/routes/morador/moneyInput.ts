/**
 * Leitura de valores em reais digitados no padrão pt-BR, sempre em centavos
 * inteiros (nunca float) para não perder precisão no caminho até a API.
 *
 * Regra:
 * - vírgula é o separador decimal, com no máximo 2 casas ("12,5", "0,99");
 * - ponto só é aceito como separador de milhar, seguido de exatamente 3
 *   dígitos ("1.500", "1.234,56");
 * - "1.50" é ambíguo (decimal em inglês? milhar incompleto?) e é rejeitado;
 * - negativos, vazio, letras e mais de uma vírgula são rejeitados;
 * - um "R$" opcional no início é ignorado.
 */
const BRL_INPUT_PATTERN = /^([1-9]\d{0,2}(?:\.\d{3})+|\d+)(?:,(\d{1,2}))?$/;

export function parseBRLToCents(input: string): number | null {
  const normalized = input.trim().replace(/^R\$\s*/i, '');
  const match = BRL_INPUT_PATTERN.exec(normalized);
  if (!match) return null;

  const integerDigits = match[1].replace(/\./g, '');
  const fractionDigits = (match[2] ?? '').padEnd(2, '0');
  const cents = Number(integerDigits) * 100 + Number(fractionDigits);
  return Number.isSafeInteger(cents) ? cents : null;
}

/** Mensagem pt-BR para o campo de valor, ou `null` quando ele é válido. */
export function moneyInputError(input: string): string | null {
  if (input.trim() === '') return 'Informe o valor da despesa.';
  const cents = parseBRLToCents(input);
  if (cents === null) {
    return 'Valor em formato inválido. Use vírgula para os centavos, como 1.234,56 ou 80,50.';
  }
  if (cents <= 0) return 'Informe um valor maior que zero.';
  return null;
}

/** Centavos → texto editável que `parseBRLToCents` lê de volta (ex.: "1500,00"). */
export function formatCentsForInput(cents: number): string {
  const safe = Math.max(0, Math.round(cents));
  const reais = Math.floor(safe / 100);
  const rest = String(safe % 100).padStart(2, '0');
  return `${reais},${rest}`;
}
