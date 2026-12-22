import type { z } from 'zod';
import { fromZodError } from '../errors';

/** Valida datos con un esquema Zod y lanza un AppError 400 legible si fallan. */
export function parseWith<S extends z.ZodType>(schema: S, data: unknown): z.output<S> {
  const result = schema.safeParse(data);
  if (!result.success) throw fromZodError(result.error);
  return result.data;
}

/** Normaliza una nota opcional: vacía o solo espacios → null. */
export function normalizeNote(note: string | null | undefined): string | null {
  if (note === undefined || note === null) return null;
  const trimmed = note.trim();
  return trimmed.length > 0 ? trimmed : null;
}

/** Devuelve un id de parámetro de ruta como string (Fastify tipa params como unknown). */
export function routeParam(params: unknown, key: string): string {
  if (params && typeof params === 'object' && key in params) {
    const value = (params as Record<string, unknown>)[key];
    if (typeof value === 'string' && value.length > 0) return value;
  }
  return '';
}
