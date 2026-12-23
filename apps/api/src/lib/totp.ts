import {
  createCipheriv,
  createDecipheriv,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from 'node:crypto';
import { hashPassword, verifyPassword } from './auth';

// ── Parámetros TOTP (RFC 6238) ───────────────────────────────────────────
export const TWO_FACTOR_ISSUER = 'AhorritosRD';
export const TWO_FACTOR_ALGORITHM = 'SHA1';
export const TWO_FACTOR_DIGITS = 6;
export const TWO_FACTOR_PERIOD_SECONDS = 30;
export const TWO_FACTOR_WINDOW_STEPS = 1;
export const TWO_FACTOR_CHALLENGE_TTL_SECONDS = 5 * 60;
export const TWO_FACTOR_MAX_ATTEMPTS = 5;
export const TWO_FACTOR_CHALLENGE_COOKIE_PATH = '/api/v1/auth';
export const REAUTH_WINDOW_MS = 5 * 60 * 1000;
export const RECOVERY_CODE_COUNT = 10;

const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
// 32 símbolos sin caracteres ambiguos (sin I, O, 0 ni 1).
const RECOVERY_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const RECOVERY_CODE_LENGTH = 12;
const ENCRYPTION_VERSION = 'v1';
const ENCRYPTION_AAD = Buffer.from('ahorritosrd:totp-secret:v1', 'utf8');

export function base32Encode(buffer: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (const byte of buffer) {
    value = ((value << 8) | byte) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      bits -= 5;
      output += BASE32_ALPHABET[(value >>> bits) & 31];
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

export function base32Decode(input: string): Buffer {
  const cleaned = input.toUpperCase().replace(/[\s-]/g, '').replace(/=+$/, '');
  const bytes: number[] = [];
  let bits = 0;
  let value = 0;
  for (const char of cleaned) {
    const index = BASE32_ALPHABET.indexOf(char);
    if (index === -1) throw new Error('Secreto TOTP inválido (Base32)');
    value = ((value << 5) | index) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((value >>> bits) & 0xff);
    }
  }
  return Buffer.from(bytes);
}

/** Secreto TOTP de 160 bits (20 bytes), codificado en Base32 sin relleno. */
export function generateTotpSecret(): string {
  return base32Encode(randomBytes(20));
}

export function generateHotp(secret: string, counter: number, digits = TWO_FACTOR_DIGITS): string {
  if (!Number.isInteger(counter) || counter < 0) {
    throw new Error('Contador HOTP inválido');
  }
  if (digits < 6 || digits > 8) {
    throw new Error('La cantidad de dígitos debe estar entre 6 y 8');
  }
  const key = base32Decode(secret);
  if (key.length === 0) throw new Error('Secreto TOTP vacío');
  const counterBuffer = Buffer.alloc(8);
  counterBuffer.writeBigUInt64BE(BigInt(counter));
  const digest = createHmac('sha1', key).update(counterBuffer).digest();
  const offset = (digest[digest.length - 1] ?? 0) & 0x0f;
  const binary =
    (((digest[offset] ?? 0) & 0x7f) << 24) |
    (((digest[offset + 1] ?? 0) & 0xff) << 16) |
    (((digest[offset + 2] ?? 0) & 0xff) << 8) |
    ((digest[offset + 3] ?? 0) & 0xff);
  const code = (binary >>> 0) % 10 ** digits;
  return code.toString().padStart(digits, '0');
}

export function totpStepAt(timeMs: number): number {
  return Math.floor(timeMs / 1000 / TWO_FACTOR_PERIOD_SECONDS);
}

export function generateTotpAtStep(
  secret: string,
  step: number,
  digits = TWO_FACTOR_DIGITS,
): string {
  return generateHotp(secret, step, digits);
}

export function generateTotp(
  secret: string,
  timeMs = Date.now(),
  digits = TWO_FACTOR_DIGITS,
): string {
  return generateTotpAtStep(secret, totpStepAt(timeMs), digits);
}

/**
 * Verifica un código TOTP contra el paso actual y ±1 (±30 s), comparando en
 * tiempo constante. Devuelve el paso que coincidió (para control de replay) o
 * null si ningún candidato coincide.
 */
export function verifyTotpCode(
  secret: string,
  code: string,
  timeMs = Date.now(),
  window = TWO_FACTOR_WINDOW_STEPS,
  digits = TWO_FACTOR_DIGITS,
): number | null {
  const normalized = code.trim();
  if (!new RegExp(`^\\d{${digits}}$`).test(normalized)) return null;
  const current = totpStepAt(timeMs);
  const given = Buffer.from(normalized, 'utf8');
  const candidates: number[] = [];
  for (let delta = 0; delta <= window; delta += 1) {
    if (delta === 0) {
      candidates.push(current);
    } else {
      if (current - delta >= 0) candidates.push(current - delta);
      candidates.push(current + delta);
    }
  }

  let matched: number | null = null;
  for (const step of candidates) {
    const expected = Buffer.from(generateTotpAtStep(secret, step, digits), 'utf8');
    const equal = expected.length === given.length && timingSafeEqual(expected, given);
    if (equal && matched === null) matched = step;
  }
  return matched;
}

/** `otpauth://` estándar para que la app de autenticación lo lea como QR. */
export function buildOtpauthUri(accountName: string, secret: string): string {
  const label = encodeURIComponent(`${TWO_FACTOR_ISSUER}:${accountName}`);
  const params = new URLSearchParams({
    secret,
    issuer: TWO_FACTOR_ISSUER,
    algorithm: TWO_FACTOR_ALGORITHM,
    digits: String(TWO_FACTOR_DIGITS),
    period: String(TWO_FACTOR_PERIOD_SECONDS),
  });
  return `otpauth://totp/${label}?${params.toString()}`;
}

// ── Cifrado del secreto TOTP (AES-256-GCM) ───────────────────────────────
export function parseTotpEncryptionKey(raw: string | undefined): Buffer {
  const value = raw?.trim() ?? '';
  if (!/^(?:[0-9a-fA-F]{64}|[A-Za-z0-9+/]{43}=?)$/.test(value)) {
    throw new Error(
      'TOTP_ENCRYPTION_KEY inválida: usa 32 bytes en base64 (44 caracteres) o 64 caracteres hexadecimales.',
    );
  }
  const key = /^[0-9a-fA-F]{64}$/.test(value)
    ? Buffer.from(value, 'hex')
    : Buffer.from(value, 'base64');
  if (key.length !== 32) {
    throw new Error('TOTP_ENCRYPTION_KEY debe medir exactamente 32 bytes.');
  }
  return key;
}

export function encryptTotpSecret(secret: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  cipher.setAAD(ENCRYPTION_AAD);
  const ciphertext = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [
    ENCRYPTION_VERSION,
    iv.toString('base64url'),
    tag.toString('base64url'),
    ciphertext.toString('base64url'),
  ].join('.');
}

export function decryptTotpSecret(payload: string, key: Buffer): string {
  const parts = payload.split('.');
  if (parts.length !== 4 || parts[0] !== ENCRYPTION_VERSION) {
    throw new Error('Formato de secreto TOTP cifrado inválido');
  }
  const iv = Buffer.from(parts[1] ?? '', 'base64url');
  const tag = Buffer.from(parts[2] ?? '', 'base64url');
  const ciphertext = Buffer.from(parts[3] ?? '', 'base64url');
  if (iv.length !== 12 || tag.length !== 16) {
    throw new Error('Secreto TOTP cifrado corrupto');
  }
  try {
    const decipher = createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAAD(ENCRYPTION_AAD);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString('utf8');
  } catch {
    throw new Error('No se pudo descifrar el secreto TOTP');
  }
}

// ── Códigos de recuperación ──────────────────────────────────────────────
function formatRecoveryCode(normalized: string): string {
  return `${normalized.slice(0, 4)}-${normalized.slice(4, 8)}-${normalized.slice(8, 12)}`;
}

export function normalizeRecoveryCode(code: string): string {
  return code.toUpperCase().replace(/[^A-Z0-9]/g, '');
}

export function generateRecoveryCodes(count = RECOVERY_CODE_COUNT): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    let normalized = '';
    for (let j = 0; j < RECOVERY_CODE_LENGTH; j += 1) {
      normalized += RECOVERY_ALPHABET[randomInt(0, RECOVERY_ALPHABET.length)] ?? 'A';
    }
    codes.push(formatRecoveryCode(normalized));
  }
  return codes;
}

export function isRecoveryCodeFormat(code: string): boolean {
  return normalizeRecoveryCode(code).length === RECOVERY_CODE_LENGTH;
}

/** Los códigos de recuperación se guardan con Argon2id, igual que las contraseñas. */
export async function hashRecoveryCode(code: string): Promise<string> {
  return hashPassword(normalizeRecoveryCode(code));
}

export async function verifyRecoveryCode(codeHash: string, code: string): Promise<boolean> {
  const normalized = normalizeRecoveryCode(code);
  if (normalized.length !== RECOVERY_CODE_LENGTH) return false;
  return verifyPassword(codeHash, normalized);
}
