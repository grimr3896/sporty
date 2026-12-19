import type { Request, Response, NextFunction } from 'express';
import { ZodError } from 'zod';
import { DatabaseUnconfiguredError } from '../config/database.ts';

export class AppError extends Error {
  statusCode: number;
  code: string;
  details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.name = 'AppError';
  }
}

export function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>,
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };
}

export function sendOk<T>(res: Response, data: T, statusCode = 200) {
  return res.status(statusCode).json({ ok: true, data });
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  if (err instanceof DatabaseUnconfiguredError) {
    return res.status(503).json({
      ok: false,
      error: { code: err.code, message: err.message },
    });
  }

  if (err instanceof AppError) {
    return res.status(err.statusCode).json({
      ok: false,
      error: { code: err.code, message: err.message, details: err.details },
    });
  }

  if (err instanceof ZodError) {
    return res.status(400).json({
      ok: false,
      error: {
        code: 'VALIDATION_ERROR',
        message: err.issues[0]?.message ?? 'Invalid input payload',
        details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
      },
    });
  }

  // Handle common PostgreSQL errors safely without leaking SQL/credentials
  const pgErr = err as { code?: string; detail?: string; message?: string };
  if (pgErr?.code === '23505') {
    return res.status(409).json({
      ok: false,
      error: { code: 'DUPLICATE_RECORD', message: 'A record with this unique value already exists.' },
    });
  }
  if (pgErr?.code === '23503') {
    return res.status(400).json({
      ok: false,
      error: { code: 'REFERENCE_ERROR', message: 'Referenced record does not exist or is in use.' },
    });
  }
  if (pgErr?.code === '23514') {
    return res.status(400).json({
      ok: false,
      error: { code: 'CONSTRAINT_VIOLATION', message: 'Input violates a database business rule.' },
    });
  }
  if (pgErr?.code === '22P02') {
    return res.status(400).json({
      ok: false,
      error: { code: 'INVALID_IDENTIFIER', message: 'Invalid ID or numeric value format.' },
    });
  }
  if (pgErr?.code === '42P01') {
    return res.status(503).json({
      ok: false,
      error: { code: 'MIGRATIONS_MISSING', message: 'Database schema is not initialized yet. Run database migrations first.' },
    });
  }

  console.error('[api] Unhandled error:', err instanceof Error ? err.message : err);
  return res.status(500).json({
    ok: false,
    error: { code: 'INTERNAL_ERROR', message: 'An unexpected server error occurred.' },
  });
}

export function getClientIp(req: Request): string {
  const fwd = req.headers['x-forwarded-for'];
  if (typeof fwd === 'string') return fwd.split(',')[0].trim();
  return req.socket.remoteAddress ?? 'unknown';
}

export function emptyToNull(val: string | null | undefined): string | null {
  if (val === undefined || val === null) return null;
  const trimmed = val.trim();
  return trimmed.length === 0 ? null : trimmed;
}
