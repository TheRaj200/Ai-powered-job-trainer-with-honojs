import { z } from 'zod';
import { entityIdSchema } from './spaces.js';

export const materialInputSchema = z
  .object({
    title: z.string().trim().min(1).max(120),
    kind: z.enum(['questions', 'topics', 'notes', 'link', 'pdf']),
    pdf: z
      .object({
        fileName: z.string().trim().min(1).max(255),
        pages: z.number().int().min(1).max(50),
      })
      .strict()
      .optional(),
    text: z.string().trim().max(12000),
    url: z
      .string()
      .max(2000)
      .refine(
        (v) => !v || (/^https?:\/\//i.test(v) && URL.canParse(v)),
        'Use an HTTP or HTTPS URL.',
      ),
  })
  .strict()
  .refine((v) => (v.kind === 'link' ? !!v.url : !!v.text), 'Add source text or a reference URL.')
  .refine(
    (v) => (v.kind === 'pdf' ? !!v.pdf : !v.pdf),
    'PDF source metadata is required only for PDF material.',
  );
export const materialSchema = materialInputSchema.extend({
  id: entityIdSchema,
  createdAt: z.string(),
});
export const intakeSchema = z
  .object({
    role: z.string().trim().min(1).max(120),
    level: z.enum(['beginner', 'intermediate', 'experienced']),
    skills: z.string().trim().min(1).max(1500),
    topics: z.string().trim().min(1).max(1500),
    excludedTopics: z.string().trim().max(1000),
    language: z.string().trim().min(1).max(60),
    startDate: z.iso.date(),
    endDate: z.iso.date(),
    // Monday first, in the space creator's timezone. Zero is a rest day.
    minutesByDay: z.array(z.number().int().min(0).max(240)).length(7),
    allowAdditions: z.boolean(),
  })
  .strict()
  .refine(
    (v) =>
      v.endDate >= v.startDate && Date.parse(v.endDate) - Date.parse(v.startDate) <= 27 * 86400000,
    'Choose a planning window of up to four weeks.',
  )
  .refine((v) => v.minutesByDay.some((n) => n > 0), 'Set availability on at least one day.');
export const plannedTaskSchema = z
  .object({
    title: z.string().trim().min(1).max(150),
    prompt: z.string().trim().min(1).max(1200),
    objective: z.string().trim().min(1).max(300),
    rubric: z.string().trim().min(1).max(800),
    scheduledDate: z.iso.date(),
    estimatedMinutes: z.number().int().min(5).max(240),
    sourceIds: z.array(entityIdSchema).max(5),
    origin: z.enum(['material', 'ai']),
    reason: z.string().trim().min(1).max(300),
  })
  .strict();
export const roadmapPlanSchema = z
  .object({
    summary: z.string().trim().min(1).max(1000),
    gaps: z.array(z.string().max(400)).max(10),
    weeks: z
      .array(
        z
          .object({
            title: z.string().trim().min(1).max(100),
            startDate: z.iso.date(),
            endDate: z.iso.date(),
            tasks: z.array(plannedTaskSchema).min(1).max(20),
          })
          .strict(),
      )
      .min(1)
      .max(4),
  })
  .strict()
  .refine(
    (v) => v.weeks.reduce((n, w) => n + w.tasks.length, 0) <= 20,
    'This planning window supports up to 20 text tasks.',
  );
export const roadmapStateSchema = z.object({
  revision: z.number().int(),
  materials: z.array(materialSchema),
  intake: intakeSchema.nullable(),
  plan: roadmapPlanSchema.nullable(),
  status: z.enum(['idle', 'queued', 'processing', 'ready', 'failed', 'active']),
  error: z.string().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  activePlanId: z.string().nullable(),
});
export const roadmapWriteSchema = z
  .object({
    expectedRevision: z.number().int().min(0),
    intake: intakeSchema,
    plan: roadmapPlanSchema.nullable(),
  })
  .strict();
export const roadmapRevisionSchema = z
  .object({ expectedRevision: z.number().int().min(0) })
  .strict();
export type MaterialInput = z.infer<typeof materialInputSchema>;
export type RoadmapIntake = z.infer<typeof intakeSchema>;
export type RoadmapPlan = z.infer<typeof roadmapPlanSchema>;
export type RoadmapState = z.infer<typeof roadmapStateSchema>;
