export type Bucket = 'NEEDS' | 'WANTS' | 'SAVINGS';

export const BUCKETS: readonly Bucket[] = ['NEEDS', 'WANTS', 'SAVINGS'] as const;

/** Bolsillos que representan gastos (todos menos ingresos). */
export const EXPENSE_BUCKETS: readonly Bucket[] = BUCKETS;

export type CategoryType = 'EXPENSE' | 'INCOME';

export interface BucketMeta {
  label: string;
  shortLabel: string;
  /** Nombre en singular para frases: "tu sobre de Ahorro". */
  overName: string;
  description: string;
  /** Color principal (hex) usado en gráficas y anillos. */
  color: string;
  /** Fondo suave (hex). */
  softColor: string;
  /** Nombre de icono lucide. */
  icon: string;
  /** Porcentaje por defecto de la regla 50/30/20. */
  defaultPercent: number;
}

export const BUCKET_META: Record<Bucket, BucketMeta> = {
  NEEDS: {
    label: 'Necesidades',
    shortLabel: 'Necesidades',
    overName: 'Necesidades',
    description:
      'Lo que necesitas para vivir: alquiler, servicios, supermercado, transporte, salud y cuotas mínimas de deudas.',
    color: '#2F6BFF',
    softColor: '#E8EFFF',
    icon: 'home',
    defaultPercent: 50,
  },
  WANTS: {
    label: 'Deseos',
    shortLabel: 'Deseos',
    overName: 'Deseos',
    description:
      'Lo que disfrutas: delivery, salidas, streaming, ropa, viajes y hobbies. Sin culpa, dentro de tu 30 %.',
    color: '#FF8A3D',
    softColor: '#FFF1E6',
    icon: 'sparkles',
    defaultPercent: 30,
  },
  SAVINGS: {
    label: 'Ahorro y deudas',
    shortLabel: 'Ahorro',
    overName: 'Ahorro',
    description: 'Tu yo del futuro: fondo de emergencia, metas, inversión y pagos extra a deudas.',
    color: '#12B76A',
    softColor: '#E6F7EF',
    icon: 'piggy-bank',
    defaultPercent: 20,
  },
};

export interface DefaultCategory {
  name: string;
  icon: string;
  type: CategoryType;
  bucket: Bucket | null;
}

/**
 * Categorías que se crean automáticamente al registrarse.
 * Cada una pertenece a un bolsillo de la regla 50/30/20 (o es de ingreso).
 */
export const DEFAULT_CATEGORIES: readonly DefaultCategory[] = [
  // ── Necesidades (50 %) ──────────────────────────────────────────────
  { name: 'Alquiler', icon: 'home', type: 'EXPENSE', bucket: 'NEEDS' },
  { name: 'Servicios del hogar', icon: 'plug', type: 'EXPENSE', bucket: 'NEEDS' },
  { name: 'Supermercado', icon: 'shopping-cart', type: 'EXPENSE', bucket: 'NEEDS' },
  { name: 'Transporte', icon: 'bus', type: 'EXPENSE', bucket: 'NEEDS' },
  { name: 'Salud', icon: 'heart-pulse', type: 'EXPENSE', bucket: 'NEEDS' },
  { name: 'Teléfono', icon: 'smartphone', type: 'EXPENSE', bucket: 'NEEDS' },
  { name: 'Seguros', icon: 'shield', type: 'EXPENSE', bucket: 'NEEDS' },
  { name: 'Cuota mínima de deudas', icon: 'credit-card', type: 'EXPENSE', bucket: 'NEEDS' },
  // ── Deseos (30 %) ───────────────────────────────────────────────────
  { name: 'Delivery y restaurantes', icon: 'utensils', type: 'EXPENSE', bucket: 'WANTS' },
  { name: 'Ocio y entretenimiento', icon: 'ticket', type: 'EXPENSE', bucket: 'WANTS' },
  { name: 'Streaming y suscripciones', icon: 'tv', type: 'EXPENSE', bucket: 'WANTS' },
  { name: 'Ropa y compras', icon: 'shirt', type: 'EXPENSE', bucket: 'WANTS' },
  { name: 'Café y salidas', icon: 'coffee', type: 'EXPENSE', bucket: 'WANTS' },
  { name: 'Viajes', icon: 'plane', type: 'EXPENSE', bucket: 'WANTS' },
  { name: 'Hobbies', icon: 'gamepad-2', type: 'EXPENSE', bucket: 'WANTS' },
  { name: 'Otros deseos', icon: 'sparkles', type: 'EXPENSE', bucket: 'WANTS' },
  // ── Ahorro y deudas (20 %) ──────────────────────────────────────────
  { name: 'Fondo de emergencia', icon: 'life-buoy', type: 'EXPENSE', bucket: 'SAVINGS' },
  { name: 'Ahorro e inversión', icon: 'piggy-bank', type: 'EXPENSE', bucket: 'SAVINGS' },
  { name: 'Pago extra de deudas', icon: 'trending-down', type: 'EXPENSE', bucket: 'SAVINGS' },
  // ── Ingresos ────────────────────────────────────────────────────────
  { name: 'Salario', icon: 'briefcase', type: 'INCOME', bucket: null },
  { name: 'Freelance', icon: 'laptop', type: 'INCOME', bucket: null },
  { name: 'Otros ingresos', icon: 'plus-circle', type: 'INCOME', bucket: null },
];

/**
 * Gastos fijos de necesidad que se sugieren en el onboarding.
 * `categoryName` coincide con una categoría por defecto para asociarlos sin fricción.
 */
export const ONBOARDING_FIXED_SUGGESTIONS: readonly { categoryName: string; icon: string }[] = [
  { categoryName: 'Alquiler', icon: 'home' },
  { categoryName: 'Servicios del hogar', icon: 'plug' },
  { categoryName: 'Teléfono', icon: 'smartphone' },
  { categoryName: 'Transporte', icon: 'bus' },
  { categoryName: 'Seguros', icon: 'shield' },
  { categoryName: 'Cuota mínima de deudas', icon: 'credit-card' },
];

/** Nombre de la meta de ahorro sugerida al inicio. */
export const SUGGESTED_EMERGENCY_GOAL_NAME = 'Fondo de emergencia';

/** Meses de necesidades que se sugieren como fondo de emergencia. */
export const EMERGENCY_FUND_MONTHS = 3;
