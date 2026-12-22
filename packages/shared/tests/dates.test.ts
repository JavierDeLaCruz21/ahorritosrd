import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonthsToMonthKey,
  compareISODate,
  daysInMonth,
  diffDays,
  isWithin,
  isoDateToUtcDate,
  isValidISODate,
  isValidMonthKey,
  lastMonthKeys,
  maxISODate,
  minISODate,
  monthKeyOf,
  monthKeyOfParts,
  monthRange,
  parseISODate,
  parseMonthKey,
  toISODate,
  todayInSantoDomingo,
  utcDateToISODate,
} from '../src/dates';
import { formatMonthLabel } from '../src/schedule';

describe('isValidISODate', () => {
  it('acepta fechas reales y rechaza imposibles o con formato incorrecto', () => {
    expect(isValidISODate('2024-02-29')).toBe(true);
    expect(isValidISODate('2026-12-21')).toBe(true);
    expect(isValidISODate('2025-02-29')).toBe(false);
    expect(isValidISODate('2026-13-01')).toBe(false);
    expect(isValidISODate('2026-00-10')).toBe(false);
    expect(isValidISODate('2026-04-31')).toBe(false);
    expect(isValidISODate('2026-4-01')).toBe(false);
    expect(isValidISODate('hola')).toBe(false);
    expect(isValidISODate('2026-12-21T00:00:00Z')).toBe(false);
    expect(isValidISODate(null)).toBe(false);
    expect(isValidISODate(20261221)).toBe(false);
    expect(isValidISODate('1899-12-31')).toBe(false);
  });
});

describe('daysInMonth', () => {
  it('conoce meses de 28, 29, 30 y 31 días', () => {
    expect(daysInMonth(2024, 2)).toBe(29);
    expect(daysInMonth(2025, 2)).toBe(28);
    expect(daysInMonth(2026, 4)).toBe(30);
    expect(daysInMonth(2026, 12)).toBe(31);
    expect(daysInMonth(2000, 2)).toBe(29);
    expect(daysInMonth(2100, 2)).toBe(28);
  });
});

describe('aritmética de fechas', () => {
  it('addDays cruza meses, años y años bisiestos', () => {
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-12-21', 0)).toBe('2026-12-21');
    expect(addDays('2024-03-01', -1)).toBe('2024-02-29');
    expect(addDays('2025-03-01', -1)).toBe('2025-02-28');
    expect(addDays('2026-12-21', 10)).toBe('2026-12-31');
  });

  it('diffDays devuelve to - from', () => {
    expect(diffDays('2026-12-01', '2026-12-21')).toBe(20);
    expect(diffDays('2026-12-21', '2026-12-01')).toBe(-20);
    expect(diffDays('2026-01-01', '2027-01-01')).toBe(365);
    expect(diffDays('2024-01-01', '2025-01-01')).toBe(366);
    expect(diffDays('2026-12-21', '2026-12-21')).toBe(0);
  });

  it('compara, ordena y verifica rangos', () => {
    expect(compareISODate('2026-12-01', '2026-12-02')).toBeLessThan(0);
    expect(compareISODate('2026-12-02', '2026-12-02')).toBe(0);
    expect(compareISODate('2027-01-01', '2026-12-31')).toBeGreaterThan(0);
    expect(minISODate('2026-12-01', '2026-11-30')).toBe('2026-11-30');
    expect(maxISODate('2026-12-01', '2026-11-30')).toBe('2026-12-01');
    expect(isWithin('2026-12-15', '2026-12-01', '2026-12-15')).toBe(true);
    expect(isWithin('2026-12-16', '2026-12-01', '2026-12-15')).toBe(false);
  });

  it('parseISODate/toISODate hacen round-trip y fallan con fechas inválidas', () => {
    expect(parseISODate('2026-12-21')).toEqual({ year: 2026, month: 12, day: 21 });
    expect(toISODate(2026, 1, 5)).toBe('2026-01-05');
    expect(() => parseISODate('2026-02-30')).toThrow('Fecha inválida');
    expect(() => parseISODate('21/12/2026')).toThrow('Fecha inválida');
  });
});

describe('meses (YYYY-MM)', () => {
  it('valida month keys', () => {
    expect(isValidMonthKey('2026-12')).toBe(true);
    expect(isValidMonthKey('2026-13')).toBe(false);
    expect(isValidMonthKey('2026-00')).toBe(false);
    expect(isValidMonthKey('2026-1')).toBe(false);
    expect(isValidMonthKey(202612)).toBe(false);
  });

  it('monthRange devuelve inicio, fin y cantidad de días', () => {
    expect(monthRange('2026-12')).toEqual({
      month: '2026-12',
      start: '2026-12-01',
      end: '2026-12-31',
      daysInMonth: 31,
    });
    expect(monthRange('2024-02')).toMatchObject({ start: '2024-02-01', end: '2024-02-29' });
    expect(monthRange('2026-11')).toMatchObject({ end: '2026-11-30', daysInMonth: 30 });
  });

  it('addMonthsToMonthKey cruza años en ambos sentidos', () => {
    expect(addMonthsToMonthKey('2026-12', 1)).toBe('2027-01');
    expect(addMonthsToMonthKey('2026-01', -1)).toBe('2025-12');
    expect(addMonthsToMonthKey('2026-12', 0)).toBe('2026-12');
    expect(addMonthsToMonthKey('2026-06', -18)).toBe('2024-12');
    expect(addMonthsToMonthKey('2026-06', 14)).toBe('2027-08');
  });

  it('lastMonthKeys devuelve meses cronológicos terminando en endMonth', () => {
    expect(lastMonthKeys('2026-12', 3)).toEqual(['2026-10', '2026-11', '2026-12']);
    expect(lastMonthKeys('2026-02', 3)).toEqual(['2025-12', '2026-01', '2026-02']);
    expect(lastMonthKeys('2026-02', 1)).toEqual(['2026-02']);
  });

  it('parseMonthKey, monthKeyOf, monthKeyOfParts y monthKeyOfParts', () => {
    expect(parseMonthKey('2026-12')).toEqual({ year: 2026, month: 12 });
    expect(() => parseMonthKey('2026-13')).toThrow('Mes inválido');
    expect(monthKeyOf('2026-12-21')).toBe('2026-12');
    expect(monthKeyOfParts(2026, 3)).toBe('2026-03');
  });
});

describe('fechas en Santo Domingo', () => {
  it('un instante UTC de madrugada sigue siendo el día anterior en RD (UTC-4)', () => {
    expect(todayInSantoDomingo(new Date('2026-12-22T02:00:00Z'))).toBe('2026-12-21');
    expect(todayInSantoDomingo(new Date('2026-12-22T03:59:59Z'))).toBe('2026-12-21');
    expect(todayInSantoDomingo(new Date('2026-12-22T04:00:00Z'))).toBe('2026-12-22');
  });

  it('isoDateToUtcDate y utcDateToISODate hacen round-trip', () => {
    const date = isoDateToUtcDate('2026-12-21');
    expect(date.toISOString()).toBe('2026-12-21T00:00:00.000Z');
    expect(utcDateToISODate(date)).toBe('2026-12-21');
  });
});

describe('formatMonthLabel', () => {
  it('formatea meses en español', () => {
    expect(formatMonthLabel('2026-12')).toBe('diciembre 2026');
    expect(formatMonthLabel('2026-12', { withDe: true })).toBe('diciembre de 2026');
    expect(formatMonthLabel('2026-01', { short: true })).toBe('ene 2026');
  });
});
