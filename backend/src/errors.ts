/**
 * Typed application errors.
 *
 * Each error carries an HTTP status code so the central error handler can
 * respond correctly without any string-matching logic in route handlers.
 */
export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    message: string
  ) {
    super(message);
    this.name = this.constructor.name;
  }
}

export class NotFoundError extends AppError {
  constructor(message: string) { super(404, message); }
}

export class ValidationError extends AppError {
  constructor(message: string) { super(400, message); }
}

export class ForbiddenError extends AppError {
  constructor(message: string) { super(403, message); }
}

export class UnprocessableError extends AppError {
  constructor(message: string) { super(422, message); }
}

export class ConflictError extends AppError {
  constructor(message: string) { super(409, message); }
}
