import type { Context } from 'hono';
import {
  createSpaceSchema,
  createMilestoneSchema,
  createTaskSchema,
  editTaskSchema,
  draftSchema,
  submitSchema,
  inviteCodeSchema,
  archiveSchema,
  taskArchiveSchema,
  entityIdSchema,
  pageQuerySchema,
} from '@interview-trainer/contracts';
import type { RequestEnv } from '../../middleware/authentication.js';
import { readJson } from '../../lib/http.js';
import { AppError } from '../../lib/errors.js';
import type { SpacesService } from './spaces.service.js';
type C = Context<RequestEnv>;
const id = (c: C, key = 'id') => {
  const result = entityIdSchema.safeParse(c.req.param(key));
  if (!result.success) throw new AppError('NOT_FOUND', 'Resource not found.', 404);
  return result.data;
};
export function spacesController(service: SpacesService) {
  return {
    create: async (c: C) =>
      c.json(
        await service.create(
          c.get('auth'),
          c.get('requestId'),
          createSpaceSchema.parse(await readJson(c.req)),
        ),
        201,
      ),
    list: async (c: C) => {
      const { page, limit } = pageQuerySchema.parse(c.req.query());
      return c.json(
        await service.list(
          c.get('auth'),
          c.get('requestId'),
          page,
          limit,
          c.req.query('scope') === 'all',
        ),
      );
    },
    detail: async (c: C) => c.json(await service.detail(c.get('auth'), c.get('requestId'), id(c))),
    archive: async (c: C) => {
      await service.archive(
        c.get('auth'),
        c.get('requestId'),
        id(c),
        archiveSchema.parse(await readJson(c.req)).archived,
      );
      return c.body(null, 204);
    },
    milestone: async (c: C) =>
      c.json(
        await service.milestone(
          c.get('auth'),
          c.get('requestId'),
          id(c),
          createMilestoneSchema.parse(await readJson(c.req)),
        ),
        201,
      ),
    task: async (c: C) =>
      c.json(
        await service.task(
          c.get('auth'),
          c.get('requestId'),
          id(c),
          createTaskSchema.parse(await readJson(c.req)),
        ),
        201,
      ),
    editTask: async (c: C) =>
      c.json(
        await service.task(
          c.get('auth'),
          c.get('requestId'),
          id(c),
          editTaskSchema.parse(await readJson(c.req)),
          id(c, 'taskId'),
        ),
      ),
    archiveTask: async (c: C) => {
      const input = taskArchiveSchema.parse(await readJson(c.req));
      await service.archiveTask(
        c.get('auth'),
        c.get('requestId'),
        id(c),
        id(c, 'taskId'),
        input.archived,
        input.expectedVersion,
      );
      return c.body(null, 204);
    },
    taskDetail: async (c: C) => {
      const member = c.req.query('memberId');
      const { page } = pageQuerySchema.parse(c.req.query());
      return c.json(
        await service.taskDetail(
          c.get('auth'),
          c.get('requestId'),
          id(c),
          id(c, 'taskId'),
          member ? entityIdSchema.parse(member) : undefined,
          page,
        ),
      );
    },
    draft: async (c: C) =>
      c.json(
        await service.draft(
          c.get('auth'),
          c.get('requestId'),
          id(c),
          id(c, 'taskId'),
          draftSchema.parse(await readJson(c.req)),
        ),
      ),
    submit: async (c: C) =>
      c.json(
        await service.submit(
          c.get('auth'),
          c.get('requestId'),
          id(c),
          id(c, 'taskId'),
          submitSchema.parse(await readJson(c.req)),
        ),
        201,
      ),
    progress: async (c: C) =>
      c.json(await service.progress(c.get('auth'), c.get('requestId'), id(c))),
    invite: async (c: C) =>
      c.json(await service.invite(c.get('auth'), c.get('requestId'), id(c)), 201),
    invitations: async (c: C) =>
      c.json(await service.invitations(c.get('auth'), c.get('requestId'), id(c))),
    revoke: async (c: C) => {
      await service.revokeInvite(c.get('auth'), c.get('requestId'), id(c), id(c, 'inviteId'));
      return c.body(null, 204);
    },
    preview: async (c: C) =>
      c.json(
        await service.preview(
          c.get('auth'),
          c.get('requestId'),
          inviteCodeSchema.parse(await readJson(c.req)).code,
        ),
      ),
    join: async (c: C) =>
      c.json(
        await service.join(
          c.get('auth'),
          c.get('requestId'),
          inviteCodeSchema.parse(await readJson(c.req)).code,
        ),
      ),
    remove: async (c: C) => {
      await service.remove(c.get('auth'), c.get('requestId'), id(c), id(c, 'memberId'));
      return c.body(null, 204);
    },
    leave: async (c: C) => {
      await service.leave(c.get('auth'), c.get('requestId'), id(c));
      return c.body(null, 204);
    },
    history: async (c: C) => {
      const { page, limit } = pageQuerySchema.parse(c.req.query());
      return c.json(await service.history(c.get('auth'), c.get('requestId'), page, limit));
    },
  };
}
