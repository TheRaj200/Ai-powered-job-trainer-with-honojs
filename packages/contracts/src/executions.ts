import { z } from 'zod';
export const runInputSchema = z
  .object({
    version: z.number().int().positive(),
    code: z
      .string()
      .min(1)
      .max(8000)
      .refine((s) => !!s.trim(), 'Write some code first.'),
    idempotencyKey: z.uuid(),
  })
  .strict();
export const sampleResultSchema = z.object({
  status: z.enum(['passed', 'wrong_output', 'runtime_error', 'timeout', 'compile_error']),
  stdout: z.string().max(8000),
  stderr: z.string().max(8000),
});
export const executionSchema = z.object({
  id: z.string(),
  version: z.number(),
  code: z.string(),
  status: z.enum(['queued', 'processing', 'completed', 'failed']),
  results: z.array(sampleResultSchema),
  error: z.string().nullable(),
  createdAt: z.string(),
  samples: z.array(z.object({ input: z.string(), output: z.string() })),
});
export const executionsResponseSchema = z.object({
  enabled: z.boolean(),
  latest: executionSchema.nullable(),
});
export type RunInput = z.infer<typeof runInputSchema>;
export type SampleResult = z.infer<typeof sampleResultSchema>;
export type Execution = z.infer<typeof executionSchema>;
