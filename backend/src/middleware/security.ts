import type { MiddlewareHandler } from 'hono';
import { AppError } from '../lib/errors.js';

export function sameOriginWrites(origin: string): MiddlewareHandler {
  return async (c, next) => {
    if (!['GET', 'HEAD', 'OPTIONS'].includes(c.req.method)) {
      if (
        c.req.header('origin') !== origin ||
        c.req.header('x-requested-with') !== 'interview-trainer'
      ) {
        throw new AppError(
          'CSRF_REJECTED',
          'This request could not be verified. Reload and try again.',
          403,
        );
      }
    }
    await next();
  };
}
