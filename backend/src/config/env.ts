import { z } from 'zod';

const schema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(3000),
    APP_ORIGIN: z.string().url().default('http://localhost:5173'),
    MONGODB_URI: z.string().regex(/^mongodb(?:\+srv)?:\/\//),
    MONGODB_DB: z.string().min(1).default('interview_trainer'),
    GOOGLE_CLIENT_ID: z.string().min(1).optional(),
    GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
    GITHUB_CLIENT_ID: z.string().min(1).optional(),
    GITHUB_CLIENT_SECRET: z.string().min(1).optional(),
    LOG_LEVEL: z.enum(['debug', 'info', 'warn', 'error', 'silent']).default('info'),
    CODE_RUNNER: z.enum(['disabled', 'judge0']).default('disabled'),
    JUDGE0_URL: z
      .string()
      .url()
      .refine((s) => {
        const u = new URL(s);
        return u.protocol === 'https:' && !u.username && !u.password && !u.search && !u.hash;
      }, 'Use an HTTPS runner URL without credentials or query parameters.')
      .optional(),
    JUDGE0_JAVASCRIPT_ID: z.coerce.number().int().positive().optional(),
    JUDGE0_AUTH_TOKEN: z.string().min(1).optional(),
    JUDGE0_RAPIDAPI_KEY: z.string().min(1).optional(),
    CODE_RUNS_PER_USER: z.coerce.number().int().min(1).max(100).default(20),
    CODE_RUNS_GLOBAL: z.coerce.number().int().min(1).max(10000).default(200),
    AI_PROVIDER: z.enum(['disabled', 'inception', 'gemini', 'openai']).default('disabled'),
    INCEPTION_API_KEY: z.string().trim().min(1).optional(),
    INCEPTION_MODEL: z.string().trim().min(1).max(100).default('mercury-3'),
    GEMINI_API_KEY: z.string().trim().min(1).optional(),
    GEMINI_MODEL: z
      .string()
      .regex(/^[a-zA-Z0-9._-]+$/)
      .default('gemini-3.5-flash-lite'),
    OPENAI_API_KEY: z.string().trim().min(1).optional(),
    OPENAI_MODEL: z.string().trim().min(1).max(100).default('gpt-5-mini'),
    AI_TIMEOUT_MS: z.coerce.number().int().min(1000).max(120000).default(60000),
    AI_MAX_OUTPUT_TOKENS: z.coerce.number().int().min(1024).max(16000).default(6000),
    AI_DAILY_REVIEWS_PER_USER: z.coerce.number().int().min(1).max(500).default(30),
    AI_DAILY_REVIEWS_GLOBAL: z.coerce.number().int().min(1).max(10000).default(300),
  })
  .superRefine((value, ctx) => {
    if (value.CODE_RUNNER === 'judge0' && (!value.JUDGE0_URL || !value.JUDGE0_JAVASCRIPT_ID))
      ctx.addIssue({
        code: 'custom',
        path: ['CODE_RUNNER'],
        message: 'Set JUDGE0_URL and JUDGE0_JAVASCRIPT_ID before enabling execution.',
      });
    const keys = {
      inception: value.INCEPTION_API_KEY,
      gemini: value.GEMINI_API_KEY,
      openai: value.OPENAI_API_KEY,
    };
    if (value.AI_PROVIDER !== 'disabled' && !keys[value.AI_PROVIDER])
      ctx.addIssue({
        code: 'custom',
        path: ['AI_PROVIDER'],
        message: 'Configure the selected provider API key, or set AI_PROVIDER=disabled.',
      });
    const origin = new URL(value.APP_ORIGIN);
    if (origin.origin !== value.APP_ORIGIN || origin.username || origin.password) {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: 'Use an origin only, without a trailing slash or path.',
      });
    }
    if (value.NODE_ENV === 'production' && origin.protocol !== 'https:') {
      ctx.addIssue({
        code: 'custom',
        path: ['APP_ORIGIN'],
        message: 'HTTPS is required in production.',
      });
    }
    for (const provider of ['GOOGLE', 'GITHUB'] as const) {
      const id = value[`${provider}_CLIENT_ID`];
      const secret = value[`${provider}_CLIENT_SECRET`];
      if (Boolean(id) !== Boolean(secret) || (value.NODE_ENV === 'production' && !id)) {
        ctx.addIssue({
          code: 'custom',
          path: [`${provider}_CLIENT_ID`],
          message: 'Configure both client ID and secret (required in production).',
        });
      }
    }
  });

export type Env = z.infer<typeof schema>;
export function readEnv(input: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(input);
  if (!parsed.success) {
    // Never include supplied values: connection strings and client secrets are sensitive.
    throw new Error(
      `Invalid configuration: ${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}`,
    );
  }
  return parsed.data;
}
