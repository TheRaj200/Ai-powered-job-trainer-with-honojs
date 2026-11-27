import { z } from 'zod';
import { feedbackSchema, type Feedback } from '@interview-trainer/contracts';
import type { Env } from '../../config/env.js';
export class AIError extends Error {
  constructor(
    public code: string,
    public retryable = false,
  ) {
    super(code);
  }
}
export interface ReviewProvider {
  name: string;
  model: string;
  generate(system: string, input: string): Promise<Feedback>;
}
// Keep transport server-only. No SDK retries: the durable worker owns retry policy.
export function createReviewProvider(env: Env, send: typeof fetch = fetch): ReviewProvider | null {
  return createStructuredProvider(env, feedbackSchema, 'interview_feedback', send);
}
export function createStructuredProvider<T>(
  env: Env,
  output: z.ZodType<T>,
  schemaName: string,
  send: typeof fetch = fetch,
): { name: string; model: string; generate(system: string, input: string): Promise<T> } | null {
  const name = env.AI_PROVIDER;
  if (name === 'disabled') return null;
  const configs = {
    inception: { key: env.INCEPTION_API_KEY!, model: env.INCEPTION_MODEL },
    gemini: { key: env.GEMINI_API_KEY!, model: env.GEMINI_MODEL },
    openai: { key: env.OPENAI_API_KEY!, model: env.OPENAI_MODEL },
  };
  const { key, model } = configs[name];
  const schema = z.toJSONSchema(output);
  delete schema.$schema;
  return {
    name,
    model,
    async generate(system, input) {
      const format = { name: schemaName, strict: true, schema };
      const endpoint =
        name === 'inception'
          ? 'https://api.inceptionlabs.ai/v1/chat/completions'
          : name === 'openai'
            ? 'https://api.openai.com/v1/responses'
            : `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent`;
      const body =
        name === 'inception'
          ? {
              model,
              messages: [
                { role: 'system', content: system },
                { role: 'user', content: input },
              ],
              response_format: { type: 'json_schema', json_schema: format },
              max_completion_tokens: env.AI_MAX_OUTPUT_TOKENS,
            }
          : name === 'openai'
            ? {
                model,
                store: false,
                instructions: system,
                input,
                text: { format: { type: 'json_schema', ...format } },
                max_output_tokens: env.AI_MAX_OUTPUT_TOKENS,
              }
            : {
                systemInstruction: { parts: [{ text: system }] },
                contents: [{ role: 'user', parts: [{ text: input }] }],
                generationConfig: {
                  responseMimeType: 'application/json',
                  responseJsonSchema: schema,
                  maxOutputTokens: env.AI_MAX_OUTPUT_TOKENS,
                },
              };
      let data: unknown;
      try {
        const response = await send(endpoint, {
          method: 'POST',
          redirect: 'error',
          headers: {
            'Content-Type': 'application/json',
            ...(name === 'gemini' ? { 'x-goog-api-key': key } : { Authorization: `Bearer ${key}` }),
          },
          body: JSON.stringify(body),
          signal: AbortSignal.timeout(env.AI_TIMEOUT_MS),
        });
        if (!response.ok) {
          await response.body?.cancel();
          throw new AIError(
            response.status === 429
              ? 'PROVIDER_RATE_LIMIT'
              : response.status === 401 || response.status === 403
                ? 'PROVIDER_AUTH'
                : 'PROVIDER_ERROR',
            response.status === 429 || response.status >= 500,
          );
        }
        // Bound both the response body and the request lifetime; never log provider error bodies.
        const reader = response.body?.getReader();
        if (!reader) throw new AIError('INVALID_OUTPUT');
        let size = 0;
        const chunks: Uint8Array[] = [];
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 256000) {
            await reader.cancel();
            throw new AIError('OUTPUT_TOO_LARGE');
          }
          chunks.push(value);
        }
        data = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch (e) {
        if (e instanceof AIError) throw e;
        if (e instanceof SyntaxError) throw new AIError('INVALID_OUTPUT');
        throw new AIError('PROVIDER_UNREACHABLE', true);
      }
      try {
        let text: string;
        if (name === 'inception') {
          const result = z
            .object({
              choices: z
                .array(
                  z.object({
                    finish_reason: z.string(),
                    message: z.object({
                      content: z.string().nullable(),
                      refusal: z.string().nullish(),
                    }),
                  }),
                )
                .min(1),
            })
            .parse(data).choices[0]!;
          if (result.finish_reason !== 'stop' || result.message.refusal || !result.message.content)
            throw new AIError('INCOMPLETE_OR_REFUSED');
          text = result.message.content;
        } else if (name === 'openai') {
          const result = z
            .object({
              status: z.string(),
              output: z.array(
                z.object({
                  type: z.string(),
                  content: z
                    .array(z.object({ type: z.string(), text: z.string().optional() }))
                    .optional(),
                }),
              ),
            })
            .parse(data);
          if (
            result.status !== 'completed' ||
            result.output.some((o) => o.content?.some((c) => c.type === 'refusal'))
          )
            throw new AIError('INCOMPLETE_OR_REFUSED');
          text = result.output
            .filter((o) => o.type === 'message')
            .flatMap((o) => o.content ?? [])
            .filter((c) => c.type === 'output_text')
            .map((c) => c.text ?? '')
            .join('');
        } else {
          const result = z
            .object({
              candidates: z
                .array(
                  z.object({
                    finishReason: z.string(),
                    content: z.object({
                      parts: z.array(
                        z.object({ text: z.string().optional(), thought: z.boolean().optional() }),
                      ),
                    }),
                  }),
                )
                .min(1),
            })
            .parse(data).candidates[0]!;
          if (result.finishReason !== 'STOP') throw new AIError('INCOMPLETE_OR_REFUSED');
          text = result.content.parts
            .filter((p) => !p.thought)
            .map((p) => p.text ?? '')
            .join('');
        }
        return output.parse(JSON.parse(text));
      } catch (e) {
        if (e instanceof AIError) throw e;
        throw new AIError('INVALID_OUTPUT');
      }
    },
  };
}
