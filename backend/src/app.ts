import { roadmapsRoutes } from './modules/roadmaps/roadmaps.routes.js';
import { executionsRoutes } from './modules/executions/executions.routes.js';
import type { ExecutionsService } from './modules/executions/executions.service.js';
import type { RoadmapsService } from './modules/roadmaps/roadmaps.service.js';
import { apiCompression } from './middleware/compression.js';
import { errorHandler } from './middleware/error-handler.js';
import { Hono } from 'hono';
import { cors } from 'hono/cors';
import { secureHeaders } from 'hono/secure-headers';
import { bodyLimit } from 'hono/body-limit';
import { randomUUID } from 'node:crypto';
import type { Logger } from 'pino';
import type { Env } from './config/env.js';
import type { AuthService } from './modules/auth/auth.service.js';
import type { OAuthGateway } from './integrations/passport/passport.adapter.js';
import { authRoutes } from './modules/auth/auth.routes.js';
import { sameOriginWrites } from './middleware/security.js';
import { AppError } from './lib/errors.js';
import { loadSession, type RequestEnv } from './middleware/authentication.js';
import { adminRoutes } from './modules/admin/admin.routes.js';
import type { AdminService } from './modules/admin/admin.service.js';
import type { SpacesService } from './modules/spaces/spaces.service.js';
import { spacesRoutes } from './modules/spaces/spaces.routes.js';
import { reviewsRoutes } from './modules/reviews/reviews.routes.js';
import type { ReviewsService } from './modules/reviews/reviews.service.js';

export function createApp(
  env: Env,
  service: AuthService,
  gateway: OAuthGateway,
  logger: Logger,
  admin?: AdminService,
  spaces?: SpacesService,
  reviews?: ReviewsService,
  roadmaps?: RoadmapsService,
  executions?: ExecutionsService,
) {
  const app = new Hono<RequestEnv>();
  app.use('*', async (c, next) => {
    const requestId = randomUUID();
    c.set('requestId', requestId);
    c.header('X-Request-ID', requestId);
    const started = Date.now();
    await next();
    // No query strings, cookies, bodies, provider profiles, or raw exception messages.
    logger.info(
      {
        requestId,
        method: c.req.method,
        path: c.req.path,
        status: c.res.status,
        durationMs: Date.now() - started,
      },
      'request',
    );
  });
  app.use('/api/*', apiCompression);
  app.use('*', secureHeaders({ referrerPolicy: 'no-referrer' }));
  app.use(
    '/api/*',
    cors({
      origin: env.APP_ORIGIN,
      credentials: true,
      allowMethods: ['GET', 'POST', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'X-Requested-With'],
    }),
  );
  app.use('/api/*', async (c, next) =>
    bodyLimit({
      maxSize: c.req.path.startsWith('/api/roadmaps/') ? 256 * 1024 : 64 * 1024,
      onError: () => {
        throw new AppError('BODY_TOO_LARGE', 'Request body is too large.', 413);
      },
    })(c, next),
  );
  app.use('/api/*', async (c, next) => {
    c.header('Cache-Control', 'no-store');
    await next();
  });
  app.use('/api/*', sameOriginWrites(env.APP_ORIGIN));
  app.onError(errorHandler(env, logger));
  app.notFound((c) =>
    c.json(
      {
        error: {
          code: 'NOT_FOUND',
          message: 'This endpoint does not exist.',
          requestId: c.get('requestId'),
        },
      },
      404,
    ),
  );
  app.get('/health', (c) => c.json({ status: 'ok' }));
  if (executions) {
    app.use('/api/executions/*', loadSession(service, env.APP_ORIGIN));
    app.route('/api/executions', executionsRoutes(executions));
  }
  app.route('/api/auth', authRoutes(env, service, gateway));
  if (admin) {
    app.use('/api/admin/*', loadSession(service, env.APP_ORIGIN));
    app.route('/api/admin', adminRoutes(admin));
  }
  if (spaces) {
    app.use('/api/spaces/*', loadSession(service, env.APP_ORIGIN));
    app.route('/api/spaces', spacesRoutes(spaces));
  }
  if (spaces && reviews) {
    app.use('/api/reviews/*', loadSession(service, env.APP_ORIGIN));
    app.route('/api/reviews', reviewsRoutes(reviews, spaces));
  }
  if (spaces && roadmaps) {
    app.use('/api/roadmaps/*', loadSession(service, env.APP_ORIGIN));
    app.route('/api/roadmaps', roadmapsRoutes(roadmaps, spaces));
  }
  return app;
}
