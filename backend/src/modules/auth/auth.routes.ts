import { Hono } from 'hono';
import type { Env } from '../../config/env.js';
import type { OAuthGateway } from '../../integrations/passport/passport.adapter.js';
import type { AuthService } from './auth.service.js';
import { authController } from './auth.controller.js';
import { loadSession, requireUser, type RequestEnv } from '../../middleware/authentication.js';

export function authRoutes(env: Env, service: AuthService, gateway: OAuthGateway) {
  const routes = new Hono<RequestEnv>();
  const controller = authController(env, service, gateway);
  routes.use('*', loadSession(service, env.APP_ORIGIN));
  routes.get('/providers', controller.providers);
  routes.get('/me', requireUser, controller.me);
  routes.post('/:provider{google|github}/start', controller.start);
  routes.post('/:provider{google|github}/link', requireUser, controller.link);
  routes.get('/:provider{google|github}/callback', controller.callback);
  // Logout stays idempotent when the session is already expired.
  routes.post('/logout', controller.logout);
  routes.post('/onboarding', requireUser, controller.onboarding);
  return routes;
}
