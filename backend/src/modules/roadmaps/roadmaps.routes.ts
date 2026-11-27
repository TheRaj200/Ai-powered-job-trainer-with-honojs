import { Hono } from 'hono';
import { requireUser, type RequestEnv } from '../../middleware/authentication.js';
import type { RoadmapsService } from './roadmaps.service.js';
import type { SpacesService } from '../spaces/spaces.service.js';
import { roadmapsController } from './roadmaps.controller.js';
export function roadmapsRoutes(service: RoadmapsService, spaces: SpacesService) {
  const routes = new Hono<RequestEnv>();
  const c = roadmapsController(service);
  routes.use('*', requireUser);
  routes.use('*', async (c, next) => {
    if (c.req.method === 'POST') await spaces.limitWrites(c.get('auth'), c.get('requestId'));
    await next();
  });
  routes.get('/:id', c.get);
  routes.post('/:id/materials', c.material);
  routes.post('/:id/materials/:materialId/remove', c.remove);
  routes.post('/:id/draft', c.save);
  routes.post('/:id/generate', c.generate);
  routes.post('/:id/activate', c.activate);
  return routes;
}
