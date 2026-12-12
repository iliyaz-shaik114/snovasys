import type { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { FileValidationError } from '../utils/fileValidation.js';

export function errorHandler(
  err: unknown,
  _req: Request,
  res: Response,
  _next: NextFunction
): void {
  if (err instanceof SyntaxError && 'body' in err) {
    res.status(400).json({ error: 'Invalid JSON request body' });
    return;
  }

  if (err instanceof ZodError) {
    res.status(400).json({
      error: 'Validation failed',
      details: err.errors.map((e) => ({
        path: e.path.join('.'),
        message: e.message,
      })),
    });
    return;
  }

  if (err instanceof FileValidationError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }

  if (
    err &&
    typeof err === 'object' &&
    'code' in err &&
    (err as { code?: string }).code === 'LIMIT_FILE_SIZE'
  ) {
    res.status(413).json({ error: 'Uploaded file exceeds maximum allowed size' });
    return;
  }

  // Log internally, never expose internal DB or stack details to client
  console.error('[TrustVault Error]', err);
  res.status(500).json({ error: 'An internal server error occurred' });
}
