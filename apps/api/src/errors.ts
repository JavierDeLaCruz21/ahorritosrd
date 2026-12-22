import type { ZodError } from 'zod';

/** Error de negocio con código estable para el cliente (body: { error: { code, message } }). */
export class AppError extends Error {
  readonly statusCode: number;
  readonly code: string;

  constructor(statusCode: number, code: string, message: string) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export function badRequest(message: string, code = 'BAD_REQUEST'): AppError {
  return new AppError(400, code, message);
}

export function unauthorized(
  message = 'Inicia sesión para continuar',
  code = 'UNAUTHORIZED',
): AppError {
  return new AppError(401, code, message);
}

export function forbidden(
  message = 'No tienes permiso para esta acción',
  code = 'FORBIDDEN',
): AppError {
  return new AppError(403, code, message);
}

export function notFound(message = 'Recurso no encontrado', code = 'NOT_FOUND'): AppError {
  return new AppError(404, code, message);
}

export function conflict(message: string, code = 'CONFLICT'): AppError {
  return new AppError(409, code, message);
}

/** Convierte el primer problema de Zod en un AppError 400 legible. */
export function fromZodError(error: ZodError): AppError {
  const issue = error.issues[0];
  if (!issue) return badRequest('Datos inválidos', 'VALIDATION_ERROR');
  const path = issue.path.join('.');
  const message = path ? `${capitalize(path)}: ${issue.message}` : issue.message;
  return new AppError(400, 'VALIDATION_ERROR', message);
}

function capitalize(text: string): string {
  // Nombres de campo en español legibles: "monthlyNetIncomeCents" → "monthlyNetIncomeCents"
  return text.charAt(0).toUpperCase() + text.slice(1);
}
