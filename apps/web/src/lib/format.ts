import {
  addDays,
  formatDop,
  formatMonthLabel,
  monthKeyOf,
  parseISODate,
  todayInSantoDomingo,
  type BudgetStatusResult,
  type ISODate,
} from '@ahorritosrd/shared';

export function todayISO(): ISODate {
  return todayInSantoDomingo();
}

export function currentMonthKey(): string {
  return monthKeyOf(todayISO());
}

export function capitalize(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1);
}

function utcNoon(date: ISODate): Date {
  // Mediodía UTC: evita que la zona horaria local cambie el día al formatear.
  return new Date(`${date}T12:00:00Z`);
}

/** "lunes, 22 de diciembre" */
export function longDate(date: ISODate): string {
  return capitalize(
    new Intl.DateTimeFormat('es-DO', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      timeZone: 'UTC',
    }).format(utcNoon(date)),
  );
}

/** "22 de diciembre de 2026" */
export function longDateWithYear(date: ISODate): string {
  return new Intl.DateTimeFormat('es-DO', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  }).format(utcNoon(date));
}

/** "diciembre 2026" → "Diciembre 2026" */
export function monthTitle(month: string): string {
  return capitalize(formatMonthLabel(month));
}

/** "dic 2026" */
export function monthShortTitle(month: string): string {
  return capitalize(formatMonthLabel(month, { short: true }));
}

/** Saludo según la hora en Santo Domingo. */
export function greetingForNow(now: Date = new Date()): string {
  const hour = Number(
    new Intl.DateTimeFormat('en-US', {
      hour: 'numeric',
      hourCycle: 'h23',
      timeZone: 'America/Santo_Domingo',
    }).format(now),
  );
  if (hour < 12) return 'Buenos días';
  if (hour < 19) return 'Buenas tardes';
  return 'Buenas noches';
}

/** Encabezado de grupo en la lista de movimientos: "Hoy", "Ayer" o "18 de diciembre". */
export function dayGroupLabel(date: ISODate, today: ISODate): string {
  if (date === today) return 'Hoy';
  if (date === addDays(today, -1)) return 'Ayer';
  if (date === addDays(today, 1)) return 'Mañana';
  const { year } = parseISODate(date);
  const { year: todayYear } = parseISODate(today);
  const base = new Intl.DateTimeFormat('es-DO', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    ...(year !== todayYear ? { year: 'numeric' } : {}),
    timeZone: 'UTC',
  }).format(utcNoon(date));
  return capitalize(base.replace(',', ''));
}

/** "5 dic" */
export function shortDate(date: ISODate): string {
  return capitalize(
    new Intl.DateTimeFormat('es-DO', { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(
      new Date(`${date}T12:00:00Z`),
    ),
  ).replace('.', '');
}

export function plural(count: number, singular: string, pluralForm: string): string {
  return count === 1 ? singular : pluralForm;
}

export function percentText(value: number): string {
  const rounded = Math.round(value * 10) / 10;
  return `${new Intl.NumberFormat('es-DO', { maximumFractionDigits: 1 }).format(rounded)} %`;
}

/** Monto en pesos sin decimales para espacios compactos. */
export function dopShort(cents: number): string {
  return formatDop(cents, { decimals: 'never' });
}

/**
 * Etiqueta de la quincena/mes en curso a partir del estado del presupuesto:
 * "1.ª quincena", "2.ª quincena" o "Mes completo".
 */
export function cycleTitle(status: Pick<BudgetStatusResult, 'cycle'>): string {
  if (status.cycle.count <= 1) return 'Mes completo';
  return status.cycle.index === 0 ? '1.ª quincena' : '2.ª quincena';
}

/** Texto de días restantes del ciclo o del mes. */
export function cycleSubtitle(
  status: Pick<
    BudgetStatusResult,
    'isCurrentMonth' | 'isPastMonth' | 'cycle' | 'daysRemaining' | 'month'
  >,
): string {
  if (!status.isCurrentMonth) {
    return status.isPastMonth
      ? `${monthTitle(status.month)} (cerrado)`
      : `${monthTitle(status.month)} (próximo)`;
  }
  const { daysLeft, count, end } = status.cycle;
  const endLabel = parseISODate(end).day;
  if (count > 1) {
    return `Hasta el ${endLabel} · ${daysLeft === 1 ? 'queda 1 día' : `quedan ${daysLeft} días`}`;
  }
  return daysLeft === 1 ? 'Último día del mes' : `Quedan ${daysLeft} días del mes`;
}
