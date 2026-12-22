import { existsSync } from 'node:fs';
import { resolve } from 'node:path';

// Carga apps/api/.env si existe (sin dependencia de dotenv). En tests y producción
// las variables se inyectan por entorno; si el archivo no existe se ignora.
function loadEnvFile(): void {
  const candidate = resolve(process.cwd(), '.env');
  if (!existsSync(candidate)) return;
  try {
    process.loadEnvFile(candidate);
  } catch {
    // Si el archivo está mal formado, seguimos con las variables del entorno.
  }
}

loadEnvFile();

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  host: string;
  port: number;
  databaseUrl: string;
  /** Orígenes permitidos (CORS + verificación de Origin en mutaciones). */
  allowedOrigins: string[];
  cookieName: string;
  cookieSecure: boolean;
  cookieDomain: string | undefined;
  sessionTtlMs: number;
  logLevel: string;
  /** Deshabilita rate limit (solo para pruebas). */
  rateLimitEnabled: boolean;
}

export const SESSION_COOKIE_NAME = 'ahorritosrd_session';

function parseOrigins(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(',')
    .map((origin) => origin.trim().replace(/\/+$/, ''))
    .filter((origin) => origin.length > 0);
}

function parseBoolean(raw: string | undefined, fallback: boolean): boolean {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = raw.trim().toLowerCase();
  return value === 'true' || value === '1' || value === 'yes';
}

function parseInteger(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw.trim() === '') return fallback;
  const value = Number.parseInt(raw, 10);
  return Number.isFinite(value) ? value : fallback;
}

export function loadConfig(overrides: Partial<AppConfig> = {}): AppConfig {
  const nodeEnvRaw = (process.env.NODE_ENV ?? 'development').toLowerCase();
  const nodeEnv: AppConfig['nodeEnv'] =
    nodeEnvRaw === 'production' ? 'production' : nodeEnvRaw === 'test' ? 'test' : 'development';
  const isProduction = nodeEnv === 'production';
  const port = parseInteger(process.env.PORT, 3000);
  const ttlDays = Math.max(1, parseInteger(process.env.SESSION_TTL_DAYS, 30));

  const config: AppConfig = {
    nodeEnv,
    isProduction,
    host: process.env.HOST?.trim() || '0.0.0.0',
    port,
    databaseUrl: process.env.DATABASE_URL ?? '',
    allowedOrigins: parseOrigins(process.env.APP_ORIGIN ?? 'http://localhost:5173'),
    cookieName: SESSION_COOKIE_NAME,
    cookieSecure: parseBoolean(process.env.COOKIE_SECURE, isProduction),
    cookieDomain: process.env.COOKIE_DOMAIN?.trim() || undefined,
    sessionTtlMs: ttlDays * 24 * 60 * 60 * 1000,
    logLevel: process.env.LOG_LEVEL?.trim() || (nodeEnv === 'test' ? 'silent' : 'info'),
    rateLimitEnabled: !parseBoolean(process.env.RATE_LIMIT_DISABLED, false),
    ...overrides,
  };
  return config;
}

export function assertConfig(config: AppConfig): void {
  if (!config.databaseUrl) {
    throw new Error(
      'Falta DATABASE_URL. Copia apps/api/.env.example a apps/api/.env o define la variable de entorno.',
    );
  }
  if (config.isProduction && config.allowedOrigins.length === 0) {
    throw new Error('En producción debes configurar APP_ORIGIN con el dominio público de la web.');
  }
}
