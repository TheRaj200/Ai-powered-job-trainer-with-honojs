import type { Context } from 'hono';
import { entityIdSchema, referenceInputSchema } from '@interview-trainer/contracts';
import type { RequestEnv } from '../../middleware/authentication.js';
import { readJson } from '../../lib/http.js';
import type { ReviewsService } from './reviews.service.js';
type C = Context<RequestEnv>;
const id = (c: C, key = 'id') => entityIdSchema.parse(c.req.param(key));
export function reviewsController(service: ReviewsService) {
  return {
    get: async (c: C) => c.json(await service.get(c.get('auth'), c.get('requestId'), id(c))),
    retry: async (c: C) => {
      await service.retry(c.get('auth'), c.get('requestId'), id(c));
      return c.body(null, 204);
    },
    references: async (c: C) =>
      c.json(await service.references(c.get('auth'), c.get('requestId'), id(c))),
    add: async (c: C) => {
      await service.addReference(
        c.get('auth'),
        c.get('requestId'),
        id(c),
        referenceInputSchema.parse(await readJson(c.req)),
      );
      return c.body(null, 204);
    },
    remove: async (c: C) => {
      await service.removeReference(c.get('auth'), c.get('requestId'), id(c), id(c, 'noteId'));
      return c.body(null, 204);
    },
  };
}
