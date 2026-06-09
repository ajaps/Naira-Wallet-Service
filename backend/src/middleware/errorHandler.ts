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

  // PostgreSQL unique violation (e.g. duplicate user name).
  // Idempotency conflicts are resolved in the service layer and never reach here.
  if (typeof err === 'object' && err !== null && (err as any).code === '23505') {
    const detail: string = (err as any).detail ?? '';
    const message = detail.includes('name')
      ? 'A user with that name already exists'
      : 'A resource with that value already exists';
    res.status(409).json({ success: false, error: message });
    return;
  }

  console.error('Unhandled error:', err);
  res.status(500).json({ success: false, error: 'An unexpected error occurred' });
}
