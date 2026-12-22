import { describe, expect, it } from 'vitest';
import {
  currentMonthKey,
  dateInMonthClamped,
  dayOfMonth,
  describeSegment,
  formatDayLabel,
  formatMonthLabel,
  formatMonthShort,
  formatRelativeDayLabel,
  monthBounds,
  segmentIndexForDate,
  segmentsForMonth,
} from '../src/schedule';

describe('segmentsForMonth', () => {
  it('frecuencia mensual: un solo segmento con todo el mes', () => {
    expect(segmentsForMonth('2026-12', { frequency: 'MONTHLY', firstPayDay: 15 })).toEqual([
      { start: '2026-12-01', end: '2026-12-31', index: 0, count: 1 },
    ]);
  });

  it('quincenal con pago el 15: 1–15 y 16–último día', () => {
    expect(segmentsForMonth('2026-12', { frequency: 'SEMIMONTHLY', firstPayDay: 15 })).toEqual([
      { start: '2026-12-01', end: '2026-12-15', index: 0, count: 2 },
      { start: '2026-12-16', end: '2026-12-31', index: 1, count: 2 },
    ]);
  });

  it('quincenal en febrero y con día de pago distinto', () => {
    expect(segmentsForMonth('2026-02', { frequency: 'SEMIMONTHLY', firstPayDay: 15 })).toEqual([
      { start: '2026-02-01', end: '2026-02-15', index: 0, count: 2 },
      { start: '2026-02-16', end: '2026-02-28', index: 1, count: 2 },
    ]);
    expect(segmentsForMonth('2026-12', { frequency: 'SEMIMONTHLY', firstPayDay: 10 })).toEqual([
      { start: '2026-12-01', end: '2026-12-10', index: 0, count: 2 },
      { start: '2026-12-11', end: '2026-12-31', index: 1, count: 2 },
    ]);
  });

  it('si el primer pago cae en el último día del mes no hay segundo segmento', () => {
    expect(segmentsForMonth('2026-02', { frequency: 'SEMIMONTHLY', firstPayDay: 28 })).toEqual([
      { start: '2026-02-01', end: '2026-02-28', index: 0, count: 1 },
    ]);
  });

  it('limita firstPayDay al rango 1–28', () => {
    expect(segmentsForMonth('2026-12', { frequency: 'SEMIMONTHLY', firstPayDay: 99 })).toEqual([
      { start: '2026-12-01', end: '2026-12-28', index: 0, count: 2 },
      { start: '2026-12-29', end: '2026-12-31', index: 1, count: 2 },
    ]);
    expect(segmentsForMonth('2026-12', { frequency: 'SEMIMONTHLY', firstPayDay: 0 })).toEqual([
      { start: '2026-12-01', end: '2026-12-01', index: 0, count: 2 },
      { start: '2026-12-02', end: '2026-12-31', index: 1, count: 2 },
    ]);
  });
});

describe('segmentIndexForDate', () => {
  const segments = segmentsForMonth('2026-12', { frequency: 'SEMIMONTHLY', firstPayDay: 15 });

  it('ubica fechas en su segmento', () => {
    expect(segmentIndexForDate('2026-12-01', segments)).toBe(0);
    expect(segmentIndexForDate('2026-12-15', segments)).toBe(0);
    expect(segmentIndexForDate('2026-12-16', segments)).toBe(1);
    expect(segmentIndexForDate('2026-12-31', segments)).toBe(1);
    expect(segmentIndexForDate('2027-01-01', segments)).toBe(-1);
  });
});

describe('describeSegment', () => {
  it('describe rangos dentro del mismo mes y días sueltos', () => {
    const segments = segmentsForMonth('2026-12', { frequency: 'SEMIMONTHLY', firstPayDay: 15 });
    expect(describeSegment(segments[0]!)).toBe('1–15 dic');
    expect(describeSegment(segments[1]!)).toBe('16–31 dic');
    expect(describeSegment({ start: '2026-12-05', end: '2026-12-05', index: 0, count: 1 })).toBe(
      '2026-12-05',
    );
  });
});

describe('etiquetas de fecha', () => {
  it('formatMonthLabel', () => {
    expect(formatMonthLabel('2026-01')).toBe('enero 2026');
    expect(formatMonthLabel('2026-12', { withDe: true })).toBe('diciembre de 2026');
    expect(formatMonthLabel('2026-12', { short: true })).toBe('dic 2026');
  });

  it('formatDayLabel', () => {
    expect(formatDayLabel('2026-12-21')).toBe('21 dic');
    expect(formatDayLabel('2026-12-21', { withYear: true })).toBe('21 dic 2026');
  });

  it('formatRelativeDayLabel', () => {
    expect(formatRelativeDayLabel('2026-12-21', '2026-12-21')).toBe('Hoy');
    expect(formatRelativeDayLabel('2026-12-20', '2026-12-21')).toBe('Ayer');
    expect(formatRelativeDayLabel('2026-12-19', '2026-12-21')).toBe('19 dic');
    expect(formatRelativeDayLabel('2025-12-31', '2026-01-01')).toBe('Ayer');
    expect(formatRelativeDayLabel('2025-12-30', '2026-01-01')).toBe('30 dic 2025');
  });

  it('formatMonthShort', () => {
    expect(formatMonthShort('2026-12')).toBe('dic 26');
    expect(formatMonthShort('2026-01')).toBe('ene 26');
  });
});

describe('utilidades de mes', () => {
  it('monthBounds', () => {
    expect(monthBounds('2026-02')).toEqual({ start: '2026-02-01', end: '2026-02-28' });
  });

  it('dateInMonthClamped limita el día al último del mes', () => {
    expect(dateInMonthClamped('2026-02', 31)).toBe('2026-02-28');
    expect(dateInMonthClamped('2024-02', 31)).toBe('2024-02-29');
    expect(dateInMonthClamped('2026-12', 0)).toBe('2026-12-01');
    expect(dateInMonthClamped('2026-12', 15)).toBe('2026-12-15');
  });

  it('dayOfMonth, currentMonthKey', () => {
    expect(dayOfMonth('2026-12-21')).toBe(21);
    expect(currentMonthKey('2026-12-21')).toBe('2026-12');
  });
});
