import { Hono } from 'hono';
import { requireUser, type RequestEnv } from '../../middleware/authentication.js';
import { reviewsController } from './reviews.controller.js';
import type { ReviewsService } from './reviews.service.js';
import type { SpacesService } from '../spaces/spaces.service.js';
export function reviewsRoutes(service: ReviewsService, spaces: SpacesService) {
  const routes = new Hono<RequestEnv>();
  const c = reviewsController(service);
  routes.use('*', requireUser);
  routes.use('*', async (c, next) => {
    if (c.req.method === 'POST') await spaces.limitWrites(c.get('auth'), c.get('requestId'));
    await next();
  });
  routes.get('/attempts/:id', c.get);
  routes.post('/attempts/:id/retry', c.retry);
  routes.get('/spaces/:id/references', c.references);
  routes.post('/spaces/:id/references', c.add);
  routes.post('/spaces/:id/references/:noteId/remove', c.remove);
  return routes;
}
