import type { Context } from 'hono';
import {
  adminActionSchema,
  adminUpdateSchema,
  pageQuerySchema,
} from '@interview-trainer/contracts';
import type { RequestEnv } from '../../middleware/authentication.js';
import type { AdminService } from './admin.service.js';
import { readJson } from '../../lib/http.js';
import { AppError } from '../../lib/errors.js';
import { validToken } from '../../lib/crypto.js';
export function adminController(service: AdminService) {
  const target = (c: Context<RequestEnv>) => {
    const id = c.req.param('id');
    if (!validToken(id)) throw new AppError('NOT_FOUND', 'User not found.', 404);
    return id;
  };
  return {
    list: async (c: Context<RequestEnv>) => {
      const { page, limit } = pageQuerySchema.parse(c.req.query());
      return c.json(await service.list(c.get('auth'), c.get('requestId'), page, limit));
    },
    detail: async (c: Context<RequestEnv>) =>
      c.json(await service.detail(c.get('auth'), c.get('requestId'), target(c))),
    update: async (c: Context<RequestEnv>) => {
      await service.update(
        c.get('auth'),
        c.get('requestId'),
        target(c),
        adminUpdateSchema.parse(await readJson(c.req)),
      );
      return c.body(null, 204);
    },
    remove: async (c: Context<RequestEnv>) => {
      await service.remove(
        c.get('auth'),
        c.get('requestId'),
        target(c),
        adminActionSchema.parse(await readJson(c.req)).reason,
      );
      return c.body(null, 204);
    },
    revoke: async (c: Context<RequestEnv>) => {
      await service.revoke(
        c.get('auth'),
        c.get('requestId'),
        target(c),
        adminActionSchema.parse(await readJson(c.req)).reason,
      );
      return c.body(null, 204);
    },
    history: async (c: Context<RequestEnv>) => {
      const { page, limit } = pageQuerySchema.parse(c.req.query());
      return c.json(await service.history(c.get('auth'), c.get('requestId'), page, limit));
    },
  };
}
