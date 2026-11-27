import { Hono } from 'hono';
import { requireAdmin, type RequestEnv } from '../../middleware/authentication.js';
import type { AdminService } from './admin.service.js';
import { adminController } from './admin.controller.js';
export function adminRoutes(service: AdminService) {
  const routes = new Hono<RequestEnv>();
  const controller = adminController(service);
  routes.use('*', requireAdmin);
  routes.get('/users', controller.list);
  routes.get('/users/:id', controller.detail);
  routes.post('/users/:id/update', controller.update);
  routes.post('/users/:id/delete', controller.remove);
  routes.post('/users/:id/revoke-sessions', controller.revoke);
  routes.get('/audit', controller.history);
  return routes;
}
