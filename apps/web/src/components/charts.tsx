import {
  BUCKETS,
  BUCKET_META,
  formatDop,
  formatMonthLabel,
  type Bucket,
  type BucketStatus,
  type ReportMonthDTO,
} from '@ahorritosrd/shared';
import { useId, type ReactNode } from 'react';
import { BUCKET_COLOR } from '../lib/status';

// ── Anillo de progreso simple ───────────────────────────────────────────
export function ProgressRing({
  pct,
  size = 64,
  stroke = 7,
  color = 'var(--needs)',
  trackColor,
  children,
}: {
  pct: number;
  size?: number;
  stroke?: number;
  color?: string;
  trackColor?: string;
  children?: ReactNode;
}) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const clamped = Number.isFinite(pct) ? Math.min(1, Math.max(0, pct)) : 0;
  const dash = circumference * clamped;
  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={trackColor ?? 'var(--surface-2)'}
          strokeWidth={stroke}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={`${dash} ${circumference - dash}`}
          transform={`rotate(-90 ${size / 2} ${size / 2})`}
          style={{ transition: 'stroke-dasharray 600ms ease' }}
        />
      </svg>
      <div className="absolute inset-0 flex items-center justify-center">{children}</div>
    </div>
  );
}

// ── Anillo grande con los tres sobres ───────────────────────────────────
/**
 * Anillo con tres segmentos (uno por sobre) cuyo tamaño representa la meta de cada
 * sobre y cuyo relleno sólido representa lo usado (gastado + reservado para fijos).
 */
export function BucketsRing({
  buckets,
  size = 224,
  stroke = 24,
  children,
}: {
  buckets: Record<Bucket, BucketStatus>;
  size?: number;
  stroke?: number;
  children?: ReactNode;
}) {
  const center = size / 2;
  const radius = center - stroke / 2 - 2;
  const circumference = 2 * Math.PI * radius;
  const totalAllocated = BUCKETS.reduce((sum, bucket) => sum + buckets[bucket].allocatedCents, 0);
  const gap = Math.max(4, stroke * 0.34);
  const shares =
    totalAllocated > 0
      ? BUCKETS.map((bucket) => buckets[bucket].allocatedCents / totalAllocated)
      : BUCKETS.map(() => 1 / BUCKETS.length);

  let offset = 0;
  const segments = BUCKETS.map((bucket, index) => {
    const share = shares[index] ?? 0;
    const arc = Math.max(0, circumference * share - gap);
    const start = offset + gap / 2;
    offset += circumference * share;

    const status = buckets[bucket];
    const usedCents =
      bucket === 'SAVINGS' ? status.spentCents : status.spentCents + status.committedCents;
    const ratio =
      status.allocatedCents > 0 ? Math.min(1, Math.max(0, usedCents / status.allocatedCents)) : 0;
    const fill = arc * ratio;

    return { bucket, arc, fill, start, color: BUCKET_COLOR[bucket] };
  });

  const common = {
    cx: center,
    cy: center,
    r: radius,
    fill: 'none',
    strokeWidth: stroke,
    strokeLinecap: 'round' as const,
    transform: `rotate(-90 ${center} ${center})`,
  };

  return (
    <div
      className="relative inline-flex shrink-0 items-center justify-center"
      style={{ width: size, height: size }}
      role="img"
      aria-label="Distribución de tu ingreso en los sobres de Necesidades, Deudas y Ahorro"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} aria-hidden="true">
        {segments.map((segment) => (
          <g key={segment.bucket}>
            <circle
              {...common}
              stroke={`color-mix(in srgb, ${segment.color} 17%, transparent)`}
              strokeDasharray={`${Math.max(0.01, segment.arc)} ${circumference}`}
              strokeDashoffset={-segment.start}
            />
            {segment.fill > 0.5 ? (
              <circle
                {...common}
                stroke={segment.color}
                strokeDasharray={`${segment.fill} ${circumference}`}
                strokeDashoffset={-segment.start}
                style={{ transition: 'stroke-dasharray 700ms ease' }}
              />
            ) : null}
          </g>
        ))}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        {children}
      </div>
    </div>
  );
}

// ── Historial mensual: barras por sobre ─────────────────────────────────
const TRACK_HEIGHT = 150;

/**
 * Barras agrupadas por mes. Cada sobre tiene una columna con:
 * - un riel suave cuya altura es proporcional a la meta del sobre (asignado), y
 * - un relleno sólido proporcional a lo usado (gastado + comprometido); en rojo si se excedió.
 */
export function MonthlySpendChart({ months }: { months: ReportMonthDTO[] }) {
  const maxAllocated = Math.max(
    1,
    ...months.flatMap((month) => BUCKETS.map((bucket) => month.buckets[bucket].allocatedCents)),
  );

  return (
    <div>
      <div className="no-scrollbar -mx-1 overflow-x-auto px-1 pb-1">
        <div className="flex min-w-max items-end gap-1.5 sm:gap-2">
          {months.map((month, monthIndex) => {
            const isCurrent = monthIndex === months.length - 1;
            return (
              <div
                key={month.month}
                className="flex w-[62px] shrink-0 flex-col items-center gap-2 sm:w-[76px]"
              >
                <div
                  className="flex items-end justify-center gap-[5px]"
                  style={{ height: TRACK_HEIGHT }}
                >
                  {BUCKETS.map((bucket) => {
                    const summary = month.buckets[bucket];
                    const color = BUCKET_COLOR[bucket];
                    const trackRatio = summary.allocatedCents / maxAllocated;
                    const trackPx = Math.max(10, Math.round(TRACK_HEIGHT * trackRatio));
                    const usedCents = summary.spentCents + summary.committedCents;
                    const usedRatio =
                      summary.allocatedCents > 0 ? usedCents / summary.allocatedCents : 0;
                    const fillPx = Math.min(trackPx, Math.round(trackPx * Math.min(1, usedRatio)));
                    const isOver = summary.status === 'OVER';
                    const label = `${formatMonthLabel(month.month)} · ${BUCKET_META[bucket].shortLabel}: ${formatDop(summary.spentCents)} gastado${
                      summary.committedCents > 0
                        ? ` + ${formatDop(summary.committedCents)} por pagar`
                        : ''
                    } de ${formatDop(summary.allocatedCents)} (${summary.pctUsed} %)`;
                    return (
                      <div
                        key={bucket}
                        title={label}
                        className="relative flex w-[11px] items-end overflow-hidden rounded-full sm:w-[14px]"
                        style={{
                          height: trackPx,
                          backgroundColor: `color-mix(in srgb, ${color} 16%, transparent)`,
                        }}
                      >
                        <div
                          className="w-full rounded-full"
                          style={{
                            height: fillPx,
                            backgroundColor: isOver ? 'var(--danger)' : color,
                            transition: 'height 600ms ease',
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
                <span
                  className={
                    isCurrent
                      ? 'text-[11px] font-bold text-ink'
                      : 'text-[11px] font-medium text-muted'
                  }
                >
                  {formatMonthLabel(month.month, { short: true }).replace('.', '')}
                </span>
              </div>
            );
          })}
        </div>
      </div>
      <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-muted">
        {BUCKETS.map((bucket) => (
          <span key={bucket} className="inline-flex items-center gap-1.5">
            <span
              className="size-2.5 rounded-full"
              style={{ backgroundColor: BUCKET_COLOR[bucket] }}
              aria-hidden="true"
            />
            {BUCKET_META[bucket].shortLabel}
          </span>
        ))}
        <span className="inline-flex items-center gap-1.5">
          <span className="size-2.5 rounded-full bg-danger" aria-hidden="true" />
          Excedido
        </span>
        <span className="ml-auto hidden text-[11px] sm:inline">
          La altura del riel es tu meta; el relleno, lo usado.
        </span>
      </div>
    </div>
  );
}

// ── Tasa de ahorro mensual (línea) ──────────────────────────────────────
export function SavingsRateChart({ months }: { months: ReportMonthDTO[] }) {
  const gradientId = useId();
  const width = 600;
  const height = 190;
  const pad = { left: 38, right: 16, top: 16, bottom: 28 };
  const innerW = width - pad.left - pad.right;
  const innerH = height - pad.top - pad.bottom;
  const rates = months.map((month) => month.savingsRatePct);
  const maxRate = Math.max(25, ...rates);
  const yMax = Math.ceil(maxRate / 10) * 10;
  const yFor = (value: number) => pad.top + innerH - (Math.min(value, yMax) / yMax) * innerH;
  const xFor = (index: number) =>
    months.length <= 1 ? pad.left + innerW / 2 : pad.left + (index / (months.length - 1)) * innerW;

  const points = months.map((month, index) => ({
    x: xFor(index),
    y: yFor(month.savingsRatePct),
    month,
  }));
  const linePath = points
    .map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`)
    .join(' ');
  const baseline = pad.top + innerH;
  const areaPath =
    points.length > 0
      ? `${linePath} L ${points[points.length - 1]!.x.toFixed(1)} ${baseline} L ${points[0]!.x.toFixed(1)} ${baseline} Z`
      : '';

  const gridTicks = [0, yMax / 2, yMax];
  const targetY = yFor(20);
  const labelEvery = months.length > 8 ? 2 : 1;

  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto w-full"
      role="img"
      aria-label="Tasa de ahorro mensual como porcentaje de tu ingreso"
    >
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="var(--savings)" stopOpacity="0.26" />
          <stop offset="100%" stopColor="var(--savings)" stopOpacity="0" />
        </linearGradient>
      </defs>

      {gridTicks.map((tick) => (
        <g key={tick}>
          <line
            x1={pad.left}
            x2={width - pad.right}
            y1={yFor(tick)}
            y2={yFor(tick)}
            stroke="var(--line)"
            strokeWidth="1"
          />
          <text
            x={pad.left - 8}
            y={yFor(tick) + 3.5}
            textAnchor="end"
            fontSize="10"
            fill="var(--muted)"
          >
            {Math.round(tick)} %
          </text>
        </g>
      ))}

      {/* Meta del 20 % */}
      <line
        x1={pad.left}
        x2={width - pad.right}
        y1={targetY}
        y2={targetY}
        stroke="var(--savings)"
        strokeWidth="1.2"
        strokeDasharray="5 5"
        opacity="0.65"
      />
      <text
        x={width - pad.right}
        y={targetY - 5}
        textAnchor="end"
        fontSize="10"
        fontWeight="700"
        fill="var(--savings-ink)"
      >
        Meta 20 %
      </text>

      {areaPath ? <path d={areaPath} fill={`url(#${gradientId})`} /> : null}
      {points.length > 1 ? (
        <path
          d={linePath}
          fill="none"
          stroke="var(--savings)"
          strokeWidth="2.5"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      ) : null}

      {points.map((point, index) => (
        <g key={point.month.month}>
          <circle
            cx={point.x}
            cy={point.y}
            r="4.5"
            fill="var(--surface)"
            stroke={point.month.savingsRatePct >= 20 ? 'var(--savings)' : 'var(--warning)'}
            strokeWidth="2.5"
          >
            <title>
              {`${formatMonthLabel(point.month.month)}: ${point.month.savingsRatePct} % (${formatDop(point.month.savedCents)} ahorrados)`}
            </title>
          </circle>
          {index % labelEvery === 0 || index === points.length - 1 ? (
            <text
              x={point.x}
              y={height - 8}
              textAnchor="middle"
              fontSize="10.5"
              fill={index === points.length - 1 ? 'var(--ink)' : 'var(--muted)'}
              fontWeight={index === points.length - 1 ? 700 : 500}
            >
              {formatMonthLabel(point.month.month, { short: true }).replace('.', '')}
            </text>
          ) : null}
        </g>
      ))}
    </svg>
  );
}
