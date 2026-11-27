import { Hono } from 'hono';
import { requireUser, type RequestEnv } from '../../middleware/authentication.js';
import type { ExecutionsService } from './executions.service.js';
import { executionsController } from './executions.controller.js';
export function executionsRoutes(service: ExecutionsService) {
  const routes = new Hono<RequestEnv>();
  const c = executionsController(service);
  routes.use('*', requireUser);
  routes.get('/:spaceId/:taskId', c.latest);
  routes.post('/:spaceId/:taskId', c.create);
  return routes;
}
