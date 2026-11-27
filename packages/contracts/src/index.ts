import { z } from 'zod';
export * from './spaces.js';
export * from './reviews.js';

export const providerSchema = z.enum(['google', 'github']);
export type Provider = z.infer<typeof providerSchema>;
export const roleSchema = z.enum(['user', 'admin']);
export type Role = z.infer<typeof roleSchema>;
export const authUserSchema = z.object({
  id: z.string(),
  name: z.string(),
  avatarUrl: z.string().url().nullable(),
  onboardingCompleted: z.boolean(),
  providers: z.array(providerSchema),
  role: roleSchema.default('user'),
});

export const pageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).max(10000).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});
export const adminUserSchema = authUserSchema.extend({
  status: z.enum(['active', 'disabled', 'deleted']),
  createdAt: z.string().datetime(),
  lastLoginAt: z.string().datetime().nullable(),
});
export const adminUsersSchema = z.object({
  users: z.array(adminUserSchema),
  page: z.number(),
  hasMore: z.boolean(),
});
export const adminUserDetailSchema = z.object({
  user: adminUserSchema,
  identities: z.array(
    z.object({
      provider: providerSchema,
      email: z.string().nullable(),
      emailVerified: z.boolean(),
    }),
  ),
  activeSessions: z.number(),
});
export const adminUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    role: roleSchema.optional(),
    status: z.enum(['active', 'disabled']).optional(),
    reason: z.string().trim().min(3).max(300),
  })
  .strict()
  .refine(
    (value) => value.name !== undefined || value.role !== undefined || value.status !== undefined,
    'Provide a change.',
  );
export const adminActionSchema = z.object({ reason: z.string().trim().min(3).max(300) }).strict();
export const auditEntrySchema = z.object({
  id: z.string(),
  actorId: z.string(),
  action: z.string(),
  targetId: z.string().nullable(),
  requestId: z.string(),
  createdAt: z.string().datetime(),
  reason: z.string().nullable(),
  before: z.record(z.string(), z.unknown()).nullable(),
  after: z.record(z.string(), z.unknown()).nullable(),
});
export const auditPageSchema = z.object({
  entries: z.array(auditEntrySchema),
  page: z.number(),
  hasMore: z.boolean(),
});
export type AdminUser = z.infer<typeof adminUserSchema>;
export type AdminUpdate = z.infer<typeof adminUpdateSchema>;
export type AdminDetail = z.infer<typeof adminUserDetailSchema>;
export type AuditEntry = z.infer<typeof auditEntrySchema>;
export type AuthUser = z.infer<typeof authUserSchema>;
export const sessionResponseSchema = z.object({
  user: authUserSchema,
  expiresAt: z.string().datetime(),
});
export type SessionResponse = z.infer<typeof sessionResponseSchema>;
export const authStartSchema = z
  .object({ returnTo: z.string().max(500).default('/dashboard') })
  .strict();
export const authRedirectSchema = z.object({ url: z.string().url() });
export const onboardingSchema = z.object({ name: z.string().trim().min(1).max(80) }).strict();
export const apiErrorSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    requestId: z.string(),
    fields: z.array(z.object({ path: z.string(), message: z.string() })).optional(),
  }),
});

export * from './roadmaps.js';
export * from './executions.js';
