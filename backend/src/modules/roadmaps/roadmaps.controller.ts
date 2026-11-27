import type { Context } from 'hono';
import {
  entityIdSchema,
  materialInputSchema,
  roadmapRevisionSchema,
  roadmapWriteSchema,
} from '@interview-trainer/contracts';
import type { RequestEnv } from '../../middleware/authentication.js';
import { readJson } from '../../lib/http.js';
import type { RoadmapsService } from './roadmaps.service.js';
type C = Context<RequestEnv>;
const args = (c: C) =>
  [c.get('auth'), c.get('requestId'), entityIdSchema.parse(c.req.param('id'))] as const;
export function roadmapsController(service: RoadmapsService) {
  return {
    get: async (c: C) => c.json(await service.get(...args(c))),
    material: async (c: C) => {
      const b = roadmapRevisionSchema
        .extend({ material: materialInputSchema })
        .parse(await readJson(c.req));
      return c.json(await service.material(...args(c), b.expectedRevision, b.material));
    },
    remove: async (c: C) => {
      const b = roadmapRevisionSchema.parse(await readJson(c.req));
      return c.json(
        await service.material(
          ...args(c),
          b.expectedRevision,
          null,
          entityIdSchema.parse(c.req.param('materialId')),
        ),
      );
    },
    save: async (c: C) => {
      const b = roadmapWriteSchema.parse(await readJson(c.req));
      return c.json(await service.save(...args(c), b.expectedRevision, b.intake, b.plan));
    },
    generate: async (c: C) => {
      const b = roadmapRevisionSchema.parse(await readJson(c.req));
      return c.json(await service.generate(...args(c), b.expectedRevision), 202);
    },
    activate: async (c: C) => {
      const b = roadmapRevisionSchema.parse(await readJson(c.req));
      return c.json(await service.activate(...args(c), b.expectedRevision));
    },
  };
}
