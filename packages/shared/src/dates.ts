/**
 * Fechas "solo día" (YYYY-MM-DD) sin hora ni zona horaria.
 * La app vive en America/Santo_Domingo (UTC-4 todo el año, sin horario de verano),
 * pero las fechas de negocio se guardan como días calendario para evitar corrimientos.
 */

export type ISODate = string;

export const SANTO_DOMINGO_TZ = 'America/Santo_Domingo';

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_KEY_RE = /^(\d{4})-(0[1-9]|1[0-2])$/;

export interface DateParts {
  year: number;
  /** 1-12 */
  month: number;
  /** 1-31 */
  day: number;
}

function pad(value: number, length = 2): string {
  return String(value).padStart(length, '0');
}

export function daysInMonth(year: number, month: number): number {
  // Date.UTC con día 0 del mes siguiente devuelve el último día del mes indicado.
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function toISODate(year: number, month: number, day: number): ISODate {
  return `${pad(year, 4)}-${pad(month)}-${pad(day)}`;
}

export function isValidISODate(value: unknown): value is ISODate {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE_RE.exec(value);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1900 || year > 2999) return false;
  if (month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

export function parseISODate(date: ISODate): DateParts {
  const match = ISO_DATE_RE.exec(date);
  if (!match || !isValidISODate(date)) {
    throw new Error(`Fecha inválida: ${date}`);
  }
  return { year: Number(match[1]), month: Number(match[2]), day: Number(match[3]) };
}

function toUtcMs(date: ISODate): number {
  const { year, month, day } = parseISODate(date);
  return Date.UTC(year, month - 1, day);
}

function fromUtcMs(ms: number): ISODate {
  const d = new Date(ms);
  return toISODate(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
}

/** Suma (o resta) días calendario. */
export function addDays(date: ISODate, days: number): ISODate {
  return fromUtcMs(toUtcMs(date) + days * 86_400_000);
}

/** Diferencia en días: `to - from`. */
export function diffDays(from: ISODate, to: ISODate): number {
  return Math.round((toUtcMs(to) - toUtcMs(from)) / 86_400_000);
}

/** Ordena dos fechas ISO: negativo si a < b, 0 si iguales, positivo si a > b. */
export function compareISODate(a: ISODate, b: ISODate): number {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function minISODate(a: ISODate, b: ISODate): ISODate {
  return a <= b ? a : b;
}

export function maxISODate(a: ISODate, b: ISODate): ISODate {
  return a >= b ? a : b;
}

export function isWithin(date: ISODate, start: ISODate, end: ISODate): boolean {
  return date >= start && date <= end;
}

export function isValidMonthKey(value: unknown): value is string {
  return typeof value === 'string' && MONTH_KEY_RE.test(value);
}

export function monthKeyOf(date: ISODate): string {
  return date.slice(0, 7);
}

export function monthKeyOfParts(year: number, month: number): string {
  return `${pad(year, 4)}-${pad(month)}`;
}

export function parseMonthKey(month: string): { year: number; month: number } {
  const match = MONTH_KEY_RE.exec(month);
  if (!match) throw new Error(`Mes inválido: ${month}`);
  return { year: Number(match[1]), month: Number(match[2]) };
}

export interface MonthRange {
  month: string;
  start: ISODate;
  end: ISODate;
  daysInMonth: number;
}

export function monthRange(month: string): MonthRange {
  const { year, month: m } = parseMonthKey(month);
  const total = daysInMonth(year, m);
  return {
    month,
    start: toISODate(year, m, 1),
    end: toISODate(year, m, total),
    daysInMonth: total,
  };
}

/** Suma (o resta) meses a un YYYY-MM. */
export function addMonthsToMonthKey(month: string, delta: number): string {
  const { year, month: m } = parseMonthKey(month);
  const zeroBased = year * 12 + (m - 1) + delta;
  const newYear = Math.floor(zeroBased / 12);
  const newMonth = (zeroBased % 12) + 1;
  return monthKeyOfParts(newYear, newMonth);
}

/** Lista de meses que terminan en `endMonth` (incluido), en orden cronológico. */
export function lastMonthKeys(endMonth: string, count: number): string[] {
  const keys: string[] = [];
  for (let i = count - 1; i >= 0; i -= 1) {
    keys.push(addMonthsToMonthKey(endMonth, -i));
  }
  return keys;
}

/** Fecha de hoy (YYYY-MM-DD) en la zona horaria de Santo Domingo. */
export function todayInSantoDomingo(now: Date = new Date()): ISODate {
  // en-CA produce YYYY-MM-DD.
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: SANTO_DOMINGO_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/** Convierte un YYYY-MM-DD a Date UTC medianoche (para columnas @db.Date de Prisma). */
export function isoDateToUtcDate(date: ISODate): Date {
  return new Date(toUtcMs(date));
}

/** Convierte un Date de Prisma (@db.Date, UTC medianoche) a YYYY-MM-DD. */
export function utcDateToISODate(date: Date): ISODate {
  return date.toISOString().slice(0, 10);
}
