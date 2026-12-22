import { describe, expect, it } from 'vitest';
import {
  MAX_AMOUNT_CENTS,
  centsToInputValue,
  formatDop,
  isValidAmountCents,
  parseAmountToCents,
  percentage,
  round2,
} from '../src/money';

describe('formatDop', () => {
  it('formatea pesos sin decimales cuando no hay centavos', () => {
    expect(formatDop(4_800_000)).toBe('RD$ 48,000');
    expect(formatDop(0)).toBe('RD$ 0');
  });

  it('muestra decimales solo si existen (modo auto)', () => {
    expect(formatDop(123_456)).toBe('RD$ 1,234.56');
    expect(formatDop(5)).toBe('RD$ 0.05');
    expect(formatDop(4_800_050)).toBe('RD$ 48,000.50');
  });

  it('respeta los modos always y never', () => {
    expect(formatDop(4_800_000, { decimals: 'always' })).toBe('RD$ 48,000.00');
    expect(formatDop(123_456, { decimals: 'never' })).toBe('RD$ 1,235');
  });

  it('coloca el signo negativo antes del símbolo', () => {
    expect(formatDop(-5_200)).toBe('-RD$ 52');
    expect(formatDop(-123_456)).toBe('-RD$ 1,234.56');
  });
});

describe('centsToInputValue', () => {
  it('convierte centavos a decimal sin separadores', () => {
    expect(centsToInputValue(123_456)).toBe('1234.56');
    expect(centsToInputValue(5)).toBe('0.05');
    expect(centsToInputValue(0)).toBe('0.00');
    expect(centsToInputValue(-50_505)).toBe('-505.05');
  });
});

describe('parseAmountToCents', () => {
  it.each([
    ['1234.56', 123_456],
    ['1,234.56', 123_456],
    ['RD$ 1,234.56', 123_456],
    ['RD$1,234.56', 123_456],
    ['1234,56', 123_456],
    ['1234', 123_400],
    ['0.5', 50],
    ['1,234', 123_400],
    ['$ 12.3', 1_230],
    ['0', 0],
    [' 99 ', 9_900],
    ['1,234,567.89', 123_456_789],
    ['DOP 250', 25_000],
  ])('acepta %s', (input, expected) => {
    expect(parseAmountToCents(input)).toBe(expected);
  });

  it.each([
    '',
    '   ',
    'abc',
    '-5',
    '+5',
    '12.345',
    '1.234,56',
    '1,23,456',
    '12.',
    '.50',
    '10000000',
    '1,2345',
    'RD$',
    '12 34',
    '10\u00a0000.25',
    '1.234.567',
    '10,00,00',
  ])('rechaza %j', (input) => {
    expect(parseAmountToCents(input)).toBeNull();
  });

  it('acepta exactamente el máximo permitido y rechaza un centavo más', () => {
    expect(parseAmountToCents('9999999.99')).toBe(MAX_AMOUNT_CENTS);
    expect(parseAmountToCents('10000000')).toBeNull();
  });
});

describe('isValidAmountCents', () => {
  it('valida enteros dentro de rango', () => {
    expect(isValidAmountCents(100)).toBe(true);
    expect(isValidAmountCents(MAX_AMOUNT_CENTS)).toBe(true);
    expect(isValidAmountCents(0)).toBe(false);
    expect(isValidAmountCents(0, { allowZero: true })).toBe(true);
    expect(isValidAmountCents(-1)).toBe(false);
    expect(isValidAmountCents(1.5)).toBe(false);
    expect(isValidAmountCents(MAX_AMOUNT_CENTS + 1)).toBe(false);
    expect(isValidAmountCents('100')).toBe(false);
    expect(isValidAmountCents(Number.NaN)).toBe(false);
  });
});

describe('porcentajes', () => {
  it('percentage redondea a 2 decimales y maneja denominador cero', () => {
    expect(percentage(1, 3)).toBe(33.33);
    expect(percentage(2, 3)).toBe(66.67);
    expect(percentage(0, 0)).toBe(0);
    expect(percentage(5, 0)).toBe(100);
  });

  it('round2 redondea a 2 decimales', () => {
    expect(round2(33.3333)).toBe(33.33);
    expect(round2(66.666)).toBe(66.67);
    expect(round2(50)).toBe(50);
  });
});
