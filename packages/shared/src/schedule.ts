import {
  addDays,
  daysInMonth,
  monthKeyOf,
  monthKeyOfParts,
  monthRange,
  parseISODate,
  parseMonthKey,
  toISODate,
  type ISODate,
} from './dates';

/**
 * La regla 50/30/20 es mensual. En República Dominicana muchos sueldos se pagan
 * quincenalmente (día 15 y último día del mes), así que además del mes mostramos
 * la "quincena" en curso repartiendo cada sobre en partes iguales.
 */
export type PayFrequency = 'MONTHLY' | 'SEMIMONTHLY';

export interface PaySchedule {
  frequency: PayFrequency;
  /** Primer día de pago (1-28) cuando la frecuencia es SEMIMONTHLY. El segundo es el último día del mes. */
  firstPayDay: number;
}

export interface CycleSegment {
  start: ISODate;
  end: ISODate;
  /** 0-based */
  index: number;
  count: number;
}

/**
 * Segmentos de cobro dentro de un mes calendario.
 * - MONTHLY: un solo segmento (todo el mes).
 * - SEMIMONTHLY: [1 .. firstPayDay] y [firstPayDay + 1 .. último día].
 *   Si firstPayDay es mayor o igual al último día del mes, hay un solo segmento.
 */
export function segmentsForMonth(month: string, schedule: PaySchedule): CycleSegment[] {
  const { year, month: m } = parseMonthKey(month);
  const total = daysInMonth(year, m);
  const split = Math.min(28, Math.max(1, Math.trunc(schedule.firstPayDay)));

  if (schedule.frequency !== 'SEMIMONTHLY' || split >= total) {
    return [{ start: toISODate(year, m, 1), end: toISODate(year, m, total), index: 0, count: 1 }];
  }

  return [
    { start: toISODate(year, m, 1), end: toISODate(year, m, split), index: 0, count: 2 },
    { start: toISODate(year, m, split + 1), end: toISODate(year, m, total), index: 1, count: 2 },
  ];
}

/** Índice del segmento que contiene la fecha, o -1 si ninguno. */
export function segmentIndexForDate(date: ISODate, segments: CycleSegment[]): number {
  return segments.findIndex((segment) => date >= segment.start && date <= segment.end);
}

/** Etiqueta legible de un segmento: "1–15 dic" / "16–31 dic" / "diciembre". */
export function describeSegment(segment: CycleSegment): string {
  const start = parseISODate(segment.start);
  const end = parseISODate(segment.end);
  const sameDay = segment.start === segment.end;
  if (sameDay) return segment.start;
  if (start.month === end.month) {
    return `${start.day}–${end.day} ${monthShortName(end.month)}`;
  }
  return `${start.day} ${monthShortName(start.month)} – ${end.day} ${monthShortName(end.month)}`;
}

const MONTHS_SHORT = [
  'ene',
  'feb',
  'mar',
  'abr',
  'may',
  'jun',
  'jul',
  'ago',
  'sep',
  'oct',
  'nov',
  'dic',
];
export const MONTHS_LONG = [
  'enero',
  'febrero',
  'marzo',
  'abril',
  'mayo',
  'junio',
  'julio',
  'agosto',
  'septiembre',
  'octubre',
  'noviembre',
  'diciembre',
];

function monthShortName(month: number): string {
  return MONTHS_SHORT[month - 1] ?? '';
}

/** "diciembre 2026" (o "diciembre de 2026" con `withDe`). */
export function formatMonthLabel(month: string, { withDe = false, short = false } = {}): string {
  const { year, month: m } = parseMonthKey(month);
  const name = short ? (MONTHS_SHORT[m - 1] ?? '') : (MONTHS_LONG[m - 1] ?? '');
  if (short) return `${name} ${year}`;
  return withDe ? `${name} de ${year}` : `${name} ${year}`;
}

/** "21 dic" a partir de un YYYY-MM-DD. */
export function formatDayLabel(date: ISODate, { withYear = false } = {}): string {
  const { year, month, day } = parseISODate(date);
  const base = `${day} ${monthShortName(month)}`;
  return withYear ? `${base} ${year}` : base;
}

/** "Hoy", "Ayer" o "21 dic" (con año si es de otro año). */
export function formatRelativeDayLabel(date: ISODate, today: ISODate): string {
  if (date === today) return 'Hoy';
  const { year } = parseISODate(date);
  const { year: todayYear } = parseISODate(today);
  if (date === addDays(today, -1)) return 'Ayer';
  return formatDayLabel(date, { withYear: year !== todayYear });
}

/** Devuelve el mes de hoy en Santo Domingo como YYYY-MM (útil para valores por defecto). */
export function currentMonthKey(today: ISODate): string {
  return monthKeyOf(today);
}

/** Primer y último día de la quincena/mes en curso (para consultas). */
export function monthBounds(month: string): { start: ISODate; end: ISODate } {
  const range = monthRange(month);
  return { start: range.start, end: range.end };
}

/** Número de día (1-based) dentro del mes. */
export function dayOfMonth(date: ISODate): number {
  return parseISODate(date).day;
}

/** Construye una fecha del mes dado con el día limitado al último día del mes. */
export function dateInMonthClamped(month: string, day: number): ISODate {
  const { year, month: m } = parseMonthKey(month);
  const safeDay = Math.min(Math.max(1, Math.trunc(day)), daysInMonth(year, m));
  return toISODate(year, m, safeDay);
}

/** Etiqueta corta de un mes para ejes: "dic 26". */
export function formatMonthShort(month: string): string {
  const { year, month: m } = parseMonthKey(month);
  return `${monthShortName(m)} ${String(year).slice(2)}`;
}

export { monthKeyOfParts };
