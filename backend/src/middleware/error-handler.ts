import type { ErrorHandler } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { ZodError } from 'zod';
import type { Logger } from 'pino';
import type { Env } from '../config/env.js';
import type { RequestEnv } from './authentication.js';
import { AppError } from '../lib/errors.js';
export function errorHandler(env: Env, logger: Logger): ErrorHandler<RequestEnv> {
  return (error, c) => {
    const known =
      error instanceof AppError
        ? error
        : error instanceof ZodError
          ? new AppError('VALIDATION_ERROR', 'Please check the supplied information.', 400)
          : error instanceof HTTPException
            ? new AppError('HTTP_ERROR', 'The request could not be completed.', error.status)
            : new AppError('INTERNAL_ERROR', 'Something went wrong. Please try again.', 500);
    const requestId = c.get('requestId');
    logger[known.status >= 500 ? 'error' : 'warn'](
      { requestId, code: known.code, errorType: error.name },
      'request failed',
    );
    c.header('Cache-Control', 'no-store');
    if (known.status === 429) c.header('Retry-After', '60');
    if (/^\/api\/auth\/(google|github)\/callback$/.test(c.req.path)) {
      return c.redirect(
        `${env.APP_ORIGIN}/login?error=${encodeURIComponent(known.code)}&requestId=${requestId}`,
        303,
      );
    }
    return c.json(
      {
        error: {
          code: known.code,
          message: known.message,
          requestId,
          ...(error instanceof ZodError
            ? { fields: error.issues.map((i) => ({ path: i.path.join('.'), message: i.message })) }
            : {}),
        },
      },
      known.status,
    );
  };
}
