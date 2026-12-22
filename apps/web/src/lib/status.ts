import {
  BUCKET_META,
  type AlertSeverity,
  type Bucket,
  type BucketStatusLevel,
  type HealthLevel,
} from '@ahorritosrd/shared';

/** Color de cada sobre (variable CSS que respeta el tema claro/oscuro). */
export const BUCKET_COLOR: Record<Bucket, string> = {
  NEEDS: 'var(--needs)',
  WANTS: 'var(--wants)',
  SAVINGS: 'var(--savings)',
};

export const BUCKET_SOFT: Record<Bucket, string> = {
  NEEDS: 'var(--needs-soft)',
  WANTS: 'var(--wants-soft)',
  SAVINGS: 'var(--savings-soft)',
};

export const BUCKET_TEXT: Record<Bucket, string> = {
  NEEDS: 'text-needs-ink',
  WANTS: 'text-wants-ink',
  SAVINGS: 'text-savings-ink',
};

export const BUCKET_CHIP: Record<Bucket, string> = {
  NEEDS: 'bg-needs-soft text-needs-ink',
  WANTS: 'bg-wants-soft text-wants-ink',
  SAVINGS: 'bg-savings-soft text-savings-ink',
};

export const BUCKET_ICON_BG: Record<Bucket, string> = {
  NEEDS: 'bg-needs-soft text-needs',
  WANTS: 'bg-wants-soft text-wants',
  SAVINGS: 'bg-savings-soft text-savings',
};

export function bucketLabel(bucket: Bucket): string {
  return BUCKET_META[bucket].label;
}

export function bucketShort(bucket: Bucket): string {
  return BUCKET_META[bucket].shortLabel;
}

export function bucketDescription(bucket: Bucket): string {
  return BUCKET_META[bucket].description;
}

export function bucketColorForStatus(bucket: Bucket, status: BucketStatusLevel): string {
  if (status === 'OVER') return 'var(--danger)';
  if (status === 'WATCH' && bucket !== 'SAVINGS') return 'var(--warning)';
  return BUCKET_COLOR[bucket];
}

export interface StatusMeta {
  label: string;
  chip: string;
  description: string;
}

export const BUCKET_STATUS_META: Record<BucketStatusLevel, StatusMeta> = {
  ON_TRACK: {
    label: 'Al día',
    chip: 'bg-savings-soft text-savings-ink',
    description: 'Vas dentro de tu sobre.',
  },
  WATCH: {
    label: 'Ojo',
    chip: 'bg-warning-soft text-warning-ink',
    description: 'Estás cerca del límite o por detrás de la meta.',
  },
  OVER: {
    label: 'Excedido',
    chip: 'bg-danger-soft text-danger-ink',
    description: 'Te pasaste de tu sobre este mes.',
  },
};

/** Etiqueta de estado de un sobre (Ahorro "Ojo" significa ir por detrás de la meta). */
export function bucketStatusLabel(bucket: Bucket, status: BucketStatusLevel): string {
  if (bucket === 'SAVINGS') {
    if (status === 'ON_TRACK') return 'Al día';
    return 'Por detrás';
  }
  return BUCKET_STATUS_META[status].label;
}

export const HEALTH_META: Record<
  HealthLevel,
  { label: string; short: string; chip: string; bar: string }
> = {
  GOOD: {
    label: 'Salud financiera: vas bien',
    short: 'Vas bien',
    chip: 'bg-savings-soft text-savings-ink',
    bar: 'var(--savings)',
  },
  AT_RISK: {
    label: 'Salud financiera: atención',
    short: 'Atención',
    chip: 'bg-warning-soft text-warning-ink',
    bar: 'var(--warning)',
  },
  CRITICAL: {
    label: 'Salud financiera: en riesgo',
    short: 'En riesgo',
    chip: 'bg-danger-soft text-danger-ink',
    bar: 'var(--danger)',
  },
};

export function alertChipClass(severity: AlertSeverity): string {
  switch (severity) {
    case 'success':
      return 'bg-savings-soft text-savings-ink';
    case 'warning':
      return 'bg-warning-soft text-warning-ink';
    case 'danger':
      return 'bg-danger-soft text-danger-ink';
    default:
      return 'bg-info-soft text-info-ink';
  }
}

export function alertBoxClass(severity: AlertSeverity): string {
  switch (severity) {
    case 'success':
      return 'bg-savings-soft text-savings-ink';
    case 'warning':
      return 'bg-warning-soft text-warning-ink';
    case 'danger':
      return 'bg-danger-soft text-danger-ink';
    default:
      return 'bg-info-soft text-info-ink';
  }
}
