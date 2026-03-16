import { Request, Response, NextFunction } from 'express';
import { AppError } from '../errors';

/**
 * Central error handler — must be registered LAST in the Express middleware chain.
 *
 * Catches all errors thrown by route handlers and services.
 * AppErrors map to their defined status code; anything else is a 500.
 * Internal error details are never sent to the client in production.
 */
export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  _next: NextFunction
): void {
  if (err instanceof AppError) {
    res.status(err.statusCode).json({ success: false, error: err.message });
    return;
  }

  // PostgreSQL unique violation — e.g. duplicate name or idempotency key race
  if (typeof err === 'object' && err !== null && (err as any).code === '23505') {
    res.status(409).json({ success: false, error: 'A user with that name already exists' });
    return;
  }

  console.error('Unhandled error:', err);
  res.status(500).json({ success: false, error: 'An unexpected error occurred' });
}
