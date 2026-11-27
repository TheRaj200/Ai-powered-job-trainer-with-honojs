import type { MiddlewareHandler } from 'hono';
import { getCookie } from 'hono/cookie';
import type { AuthService, AuthContext } from '../modules/auth/auth.service.js';
import { AppError } from '../lib/errors.js';

export type RequestEnv = { Variables: { auth: AuthContext | null; requestId: string } };
export const sessionCookieName = (origin: string) =>
  origin.startsWith('https://') ? '__Host-session' : 'session';
export function loadSession(service: AuthService, origin: string): MiddlewareHandler<RequestEnv> {
  return async (c, next) => {
    c.header('Cache-Control', 'no-store');
    c.set('auth', await service.authenticate(getCookie(c, sessionCookieName(origin))));
    await next();
  };
}
export const requireUser: MiddlewareHandler<RequestEnv> = async (c, next) => {
  if (!c.get('auth')) throw new AppError('SESSION_EXPIRED', 'Please sign in to continue.', 401);
  await next();
};
export const requireAdmin: MiddlewareHandler<RequestEnv> = async (c, next) => {
  const auth = c.get('auth');
  if (!auth) throw new AppError('SESSION_EXPIRED', 'Please sign in to continue.', 401);
  if (auth.user.role !== 'admin')
    throw new AppError('FORBIDDEN', 'Administrator access is required.', 403);
  await next();
};
