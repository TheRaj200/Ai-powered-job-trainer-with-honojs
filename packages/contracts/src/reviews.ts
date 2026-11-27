import { z } from 'zod';
export const reviewStatusSchema = z.enum([
  'unavailable',
  'queued',
  'processing',
  'completed',
  'failed',
]);
export const feedbackSchema = z
  .object({
    summary: z.string().min(1).max(1500),
    strengths: z
      .array(
        z
          .object({ point: z.string().min(1).max(600), evidence: z.string().min(1).max(500) })
          .strict(),
      )
      .max(6),
    issues: z
      .array(
        z
          .object({
            issue: z.string().min(1).max(600),
            evidence: z.string().max(500),
            suggestion: z.string().min(1).max(1000),
            sourceIds: z.array(z.string().max(100)).max(6),
          })
          .strict(),
      )
      .max(8),
    nextSteps: z.array(z.string().min(1).max(500)).min(1).max(5),
    uncertainty: z.string().max(1000),
  })
  .strict();
export type Feedback = z.infer<typeof feedbackSchema>;
export const reviewSourceSchema = z.object({
  id: z.string(),
  kind: z.enum(['reference', 'previous_attempt']),
  title: z.string(),
  text: z.string(),
});
export type ReviewSource = z.infer<typeof reviewSourceSchema>;
export const reviewResponseSchema = z.object({
  status: reviewStatusSchema,
  reason: z.string().nullable(),
  provider: z.string().nullable(),
  model: z.string().nullable(),
  feedback: feedbackSchema.nullable(),
  sources: z.array(reviewSourceSchema),
  canRetry: z.boolean(),
});
export const referenceInputSchema = z
  .object({ title: z.string().trim().min(1).max(150), text: z.string().trim().min(1).max(12000) })
  .strict();
export const referenceSchema = referenceInputSchema.extend({
  id: z.string(),
  createdAt: z.string(),
});
export const referenceListSchema = z.object({
  references: z.array(referenceSchema),
  canManage: z.boolean(),
});
