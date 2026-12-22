/**
 * Todo el dinero se representa en centavos enteros (integer cents).
 * RD$ 1,234.56 -> 123456. Nunca usamos floats para acumular dinero.
 */

/** Límite por movimiento: RD$ 9,999,999.99 (cabe cómodo en un INT de PostgreSQL). */
export const MAX_AMOUNT_CENTS = 999_999_999;

const DOP_FORMAT = new Intl.NumberFormat('es-DO', {
  style: 'currency',
  currency: 'DOP',
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

const DOP_FORMAT_NO_DECIMALS = new Intl.NumberFormat('es-DO', {
  style: 'currency',
  currency: 'DOP',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

export interface FormatDopOptions {
  /** 'auto' (por defecto) muestra decimales solo si existen; 'always' y 'never' fuerzan. */
  decimals?: 'auto' | 'always' | 'never';
}

/**
 * Formatea centavos como pesos dominicanos: `RD$ 48,000`, `RD$ 1,234.56`, `-RD$ 52.00`.
 * Intl usa "RD$1,234.56"; insertamos un espacio tras el símbolo para mejor lectura.
 */
export function formatDop(cents: number, options: FormatDopOptions = {}): string {
  const { decimals = 'auto' } = options;
  const rounded = Math.round(cents);
  const showDecimals =
    decimals === 'always' ? true : decimals === 'never' ? false : rounded % 100 !== 0;
  const formatter = showDecimals ? DOP_FORMAT : DOP_FORMAT_NO_DECIMALS;
  const formatted = formatter.format(Math.abs(rounded) / 100).replace('RD$', 'RD$ ');
  return rounded < 0 ? `-${formatted}` : formatted;
}

/** Convierte centavos a un string decimal sin separadores de miles: 123456 -> "1234.56". */
export function centsToInputValue(cents: number): string {
  const rounded = Math.round(cents);
  const sign = rounded < 0 ? '-' : '';
  const abs = Math.abs(rounded);
  const whole = Math.floor(abs / 100);
  const fraction = abs % 100;
  return `${sign}${whole}.${String(fraction).padStart(2, '0')}`;
}

/**
 * Parsea montos escritos por una persona a centavos.
 * Acepta "1234.56", "1,234.56", "RD$ 1,234.56", "1234,56" y "1234".
 * Devuelve null si el texto no es un monto válido (negativo, más de 2 decimales, etc.).
 */
export function parseAmountToCents(input: string): number | null {
  if (typeof input !== 'string') return null;
  let text = input.trim();
  if (text === '') return null;

  // Quitar el símbolo de moneda (y los espacios que lo siguen). No se permiten
  // espacios dentro del número: "12 34" es inválido, no "1234".
  text = text.replace(/^(rd\$|dop|\$)\s*/i, '');
  if (/\s/.test(text)) return null;
  if (text.startsWith('-') || text.startsWith('+')) return null;
  if (!/^[0-9.,]+$/.test(text)) return null;

  const hasComma = text.includes(',');
  const hasDot = text.includes('.');

  if (hasComma && hasDot) {
    // Formato RD/US: comas = miles, punto = decimales.
    if (!/^\d{1,3}(,\d{3})+(\.\d{1,2})?$/.test(text)) return null;
    text = text.replace(/,/g, '');
  } else if (hasComma) {
    if (/^\d{1,3}(,\d{3})+$/.test(text)) {
      text = text.replace(/,/g, '');
    } else if (/^\d+,\d{1,2}$/.test(text)) {
      // Coma como separador decimal ("1234,56").
      text = text.replace(',', '.');
    } else {
      return null;
    }
  } else if (hasDot) {
    if (!/^\d+\.\d{1,2}$/.test(text)) return null;
  }

  const match = /^(\d+)(?:\.(\d{1,2}))?$/.exec(text);
  if (!match) return null;

  const wholePart = match[1] ?? '0';
  const fractionPart = (match[2] ?? '').padEnd(2, '0');
  const whole = Number(wholePart);
  if (!Number.isSafeInteger(whole)) return null;

  const cents = whole * 100 + Number(fractionPart);
  if (!Number.isSafeInteger(cents) || cents < 0 || cents > MAX_AMOUNT_CENTS) return null;
  return cents;
}

export function isValidAmountCents(value: unknown, { allowZero = false } = {}): value is number {
  return (
    typeof value === 'number' &&
    Number.isSafeInteger(value) &&
    value <= MAX_AMOUNT_CENTS &&
    (allowZero ? value >= 0 : value > 0)
  );
}

/** Redondeo a 2 decimales para porcentajes y métricas derivadas (nunca para dinero). */
export function round2(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/** Calcula un porcentaje (0-100+) redondeado a 2 decimales. */
export function percentage(numerator: number, denominator: number): number {
  if (denominator <= 0) return numerator > 0 ? 100 : 0;
  return round2((numerator / denominator) * 100);
}
