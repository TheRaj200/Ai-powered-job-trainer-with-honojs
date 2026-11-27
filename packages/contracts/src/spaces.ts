import { z } from 'zod';
import { reviewStatusSchema } from './reviews.js';

export const entityIdSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
const date = z.iso.date();
export const createSpaceSchema = z
  .object({
    title: z.string().trim().min(1).max(100),
    goal: z.string().trim().min(1).max(1500),
    mode: z.enum(['personal', 'shared']),
    targetDate: date,
    dailyMinutes: z.number().int().min(10).max(720),
    timezone: z
      .string()
      .max(80)
      .refine((value) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: value });
          return true;
        } catch {
          return false;
        }
      }, 'Choose a valid timezone.'),
  })
  .strict();
export const createMilestoneSchema = z
  .object({ title: z.string().trim().min(1).max(100), startDate: date, endDate: date })
  .strict()
  .refine(
    (value) =>
      value.endDate >= value.startDate &&
      (Date.parse(value.endDate) - Date.parse(value.startDate)) / 86400000 <= 6,
    'A weekly milestone must span one to seven days.',
  );
export const codingSchema = z
  .object({
    language: z.literal('javascript'),
    starterCode: z.string().max(8000),
    samples: z
      .array(z.object({ input: z.string().max(2000), output: z.string().max(2000) }).strict())
      .min(1)
      .max(5),
  })
  .strict();
export const taskFieldsSchema = z.object({
  coding: codingSchema.optional(),
  milestoneId: entityIdSchema,
  title: z.string().trim().min(1).max(150),
  prompt: z.string().trim().min(1).max(6000),
  objective: z.string().trim().min(1).max(1000),
  rubric: z.string().trim().min(1).max(2000),
  estimatedMinutes: z.number().int().min(1).max(480),
  scheduledDate: date,
});
export const createTaskSchema = taskFieldsSchema.strict();
export const editTaskSchema = taskFieldsSchema
  .extend({ expectedVersion: z.number().int().positive() })
  .strict();
export const draftSchema = z
  .object({
    version: z.number().int().positive(),
    revision: z.number().int().min(0),
    answer: z.string().max(8000),
  })
  .strict();
export const submitSchema = z
  .object({
    version: z.number().int().positive(),
    answer: z.string().trim().min(1).max(8000),
    idempotencyKey: z.uuid(),
  })
  .strict();
export const inviteCodeSchema = z.object({ code: entityIdSchema }).strict();
export const archiveSchema = z.object({ archived: z.boolean() }).strict();
export const taskArchiveSchema = archiveSchema
  .extend({ expectedVersion: z.number().int().positive() })
  .strict();
export type CreateSpace = z.infer<typeof createSpaceSchema>;
export type CreateMilestone = z.infer<typeof createMilestoneSchema>;
export type CreateTask = z.infer<typeof createTaskSchema>;
export type EditTask = z.infer<typeof editTaskSchema>;
export type SaveDraft = z.infer<typeof draftSchema>;
export type SubmitAnswer = z.infer<typeof submitSchema>;

export const spaceSchema = createSpaceSchema.extend({
  id: entityIdSchema,
  ownerId: entityIdSchema,
  archived: z.boolean(),
  createdAt: z.string(),
  canManage: z.boolean(),
});
export const spaceListSchema = z.object({
  spaces: z.array(spaceSchema),
  page: z.number(),
  hasMore: z.boolean(),
});
export const milestoneSchema = createMilestoneSchema.safeExtend({ id: entityIdSchema });
export const provenanceSchema = z.object({
  origin: z.enum(['material', 'ai']),
  reason: z.string(),
  sources: z.array(z.object({ id: entityIdSchema, title: z.string(), url: z.string() })),
});
export const taskSchema = taskFieldsSchema.extend({
  provenance: provenanceSchema.optional(),
  id: entityIdSchema,
  version: z.number(),
  archived: z.boolean(),
});
export const memberSchema = z.object({ id: entityIdSchema, name: z.string(), owner: z.boolean() });
export const spaceDetailSchema = z.object({
  space: spaceSchema,
  milestones: z.array(milestoneSchema),
  tasks: z.array(taskSchema),
  members: z.array(memberSchema),
});
export const draftResponseSchema = z.object({ answer: z.string(), revision: z.number() });
export const attemptSchema = z.object({
  id: entityIdSchema,
  taskId: entityIdSchema,
  spaceId: entityIdSchema,
  answer: z.string(),
  version: z.number(),
  createdAt: z.string(),
  reviewStatus: reviewStatusSchema,
  snapshot: taskFieldsSchema,
  spaceTitle: z.string(),
});
export const taskDetailSchema = z.object({
  task: taskSchema,
  draft: draftResponseSchema,
  attempts: z.array(attemptSchema),
  hasMore: z.boolean(),
  memberId: entityIdSchema,
});
export const progressSchema = z.object({
  totalTasks: z.number(),
  members: z.array(
    z.object({
      id: entityIdSchema,
      name: z.string(),
      submitted: z.number(),
      drafts: z.number(),
      statuses: z.array(
        z.object({ taskId: entityIdSchema, status: z.enum(['not_started', 'draft', 'submitted']) }),
      ),
    }),
  ),
});
export const invitationSchema = z.object({
  id: entityIdSchema,
  expiresAt: z.string(),
  revoked: z.boolean(),
  createdAt: z.string(),
});
export const invitationCreatedSchema = invitationSchema.extend({ code: entityIdSchema });
export const invitePreviewSchema = z.object({
  title: z.string(),
  goal: z.string(),
  creator: z.string(),
  expiresAt: z.string(),
});
export const historySchema = z.object({
  attempts: z.array(attemptSchema),
  page: z.number(),
  hasMore: z.boolean(),
});
export type Space = z.infer<typeof spaceSchema>;
export type SpaceDetail = z.infer<typeof spaceDetailSchema>;
export type Task = z.infer<typeof taskSchema>;
export type TaskDetail = z.infer<typeof taskDetailSchema>;
export type Attempt = z.infer<typeof attemptSchema>;
export type Progress = z.infer<typeof progressSchema>;
