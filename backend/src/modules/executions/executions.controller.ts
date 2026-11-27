import type { Context } from 'hono';
import { entityIdSchema, runInputSchema } from '@interview-trainer/contracts';
import type { RequestEnv } from '../../middleware/authentication.js';
import { readJson } from '../../lib/http.js';
import type { ExecutionsService } from './executions.service.js';
export function executionsController(service: ExecutionsService) {
  const ids = (c: Context<RequestEnv>) =>
    [
      entityIdSchema.parse(c.req.param('spaceId')),
      entityIdSchema.parse(c.req.param('taskId')),
    ] as const;
  return {
    latest: async (c: Context<RequestEnv>) =>
      c.json(
        await service.latest(
          c.get('auth'),
          c.get('requestId'),
          ...ids(c),
          c.req.query('memberId') ? entityIdSchema.parse(c.req.query('memberId')) : undefined,
        ),
      ),
    create: async (c: Context<RequestEnv>) =>
      c.json(
        await service.enqueue(
          c.get('auth'),
          c.get('requestId'),
          ...ids(c),
          runInputSchema.parse(await readJson(c.req)),
        ),
        202,
      ),
  };
}
