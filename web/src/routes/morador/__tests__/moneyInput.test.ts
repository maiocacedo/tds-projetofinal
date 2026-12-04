import { describe, expect, it } from 'vitest';
import {
  formatCentsForInput,
  moneyInputError,
  parseBRLToCents,
} from '../moneyInput';

describe('parseBRLToCents (regra pt-BR)', () => {
  it.each([
    ['1500', 150_000],
    ['1.500', 150_000],
    ['1.234,56', 123_456],
    ['12,5', 1_250],
    ['0,99', 99],
    ['0', 0],
    ['1.234.567,89', 123_456_789],
    ['  42,10  ', 4_210],
    ['R$ 1.500,00', 150_000],
  ])('aceita "%s" → %i centavos', (input, cents) => {
    expect(parseBRLToCents(input)).toBe(cents);
  });

  it.each([
    '10,005',
    '1,2,3',
    '1.50',
    '1.5',
    '0.500',
    '00.500',
    '1.2345',
    '-10',
    '-1,00',
    '',
    '   ',
    'abc',
    '12a',
    ',50',
    '10,',
    '1..000',
    '.500',
    '99999999999999999999',
  ])('rejeita "%s"', (input) => {
    expect(parseBRLToCents(input)).toBeNull();
  });
});

describe('moneyInputError', () => {
  it('distingue formato inválido de valor zero', () => {
    expect(moneyInputError('1.50')).toMatch(/formato/i);
    expect(moneyInputError('')).toMatch(/informe/i);
    expect(moneyInputError('0,00')).toMatch(/maior que zero/i);
    expect(moneyInputError('1.500')).toBeNull();
    expect(moneyInputError('1.50')).not.toBe(moneyInputError('0'));
  });
});

describe('formatCentsForInput', () => {
  it('gera texto que volta a ser lido como o mesmo valor', () => {
    expect(formatCentsForInput(150_000)).toBe('1500,00');
    expect(formatCentsForInput(24_960)).toBe('249,60');
    expect(formatCentsForInput(5)).toBe('0,05');
    expect(parseBRLToCents(formatCentsForInput(123_456))).toBe(123_456);
  });
});
