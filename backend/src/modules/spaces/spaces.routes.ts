import { Hono } from 'hono';
import { requireUser, type RequestEnv } from '../../middleware/authentication.js';
import type { SpacesService } from './spaces.service.js';
import { spacesController } from './spaces.controller.js';
export function spacesRoutes(service: SpacesService) {
  const routes = new Hono<RequestEnv>();
  const c = spacesController(service);
  routes.use('*', requireUser);
  routes.use('*', async (c, next) => {
    if (c.req.method === 'POST') await service.limitWrites(c.get('auth'), c.get('requestId'));
    await next();
  });
  routes.get('/', c.list);
  routes.post('/', c.create);
  routes.get('/history', c.history);
  routes.post('/invitations/preview', c.preview);
  routes.post('/invitations/join', c.join);
  routes.get('/:id', c.detail);
  routes.post('/:id/archive', c.archive);
  routes.post('/:id/milestones', c.milestone);
  routes.post('/:id/tasks', c.task);
  routes.get('/:id/tasks/:taskId', c.taskDetail);
  routes.post('/:id/tasks/:taskId/edit', c.editTask);
  routes.post('/:id/tasks/:taskId/archive', c.archiveTask);
  routes.post('/:id/tasks/:taskId/draft', c.draft);
  routes.post('/:id/tasks/:taskId/submit', c.submit);
  routes.get('/:id/progress', c.progress);
  routes.get('/:id/invitations', c.invitations);
  routes.post('/:id/invitations', c.invite);
  routes.post('/:id/invitations/:inviteId/revoke', c.revoke);
  routes.post('/:id/members/:memberId/remove', c.remove);
  routes.post('/:id/leave', c.leave);
  return routes;
}
