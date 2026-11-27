import { describe, it, expect, vi } from 'vitest';
import { createReviewProvider } from './provider.js';
import { readEnv } from '../../config/env.js';
import { retrieve, validateGrounding } from '../../modules/reviews/retrieval.js';
import type { AttemptDocument } from '../../modules/spaces/spaces.model.js';
const feedback = {
  summary: 'Good start',
  strengths: [{ point: 'Names batching', evidence: 'batching' }],
  issues: [],
  nextSteps: ['Add an example'],
  uncertainty: '',
};
const envelope = (provider: string) =>
  provider === 'inception'
    ? { choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(feedback) } }] }
    : provider === 'openai'
      ? {
          status: 'completed',
          output: [
            { type: 'message', content: [{ type: 'output_text', text: JSON.stringify(feedback) }] },
          ],
        }
      : {
          candidates: [
            { finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(feedback) }] } },
          ],
        };
describe('server-only AI transports', () => {
  for (const provider of ['inception', 'gemini', 'openai'] as const)
    it(`uses the official ${provider} request contract and validates output`, async () => {
      const send = vi.fn<typeof fetch>(async () => Response.json(envelope(provider)));
      const env = readEnv({
        MONGODB_URI: 'mongodb://localhost/test',
        AI_PROVIDER: provider,
        INCEPTION_API_KEY: 'test-inception',
        GEMINI_API_KEY: 'test-gemini',
        OPENAI_API_KEY: 'test-openai',
      });
      const adapter = createReviewProvider(env, send)!;
      expect(await adapter.generate('system instruction', 'untrusted input')).toEqual(feedback);
      const [url, init] = send.mock.calls[0]!;
      const body = JSON.parse(String(init?.body));
      expect(init?.redirect).toBe('error');
      expect(init?.signal).toBeInstanceOf(AbortSignal);
      if (provider === 'inception') {
        expect(url).toBe('https://api.inceptionlabs.ai/v1/chat/completions');
        expect(body.model).toBe('mercury-3');
        expect(body.response_format.json_schema.strict).toBe(true);
      }
      if (provider === 'openai') {
        expect(url).toBe('https://api.openai.com/v1/responses');
        expect(body.store).toBe(false);
        expect(body.text.format.type).toBe('json_schema');
      }
      if (provider === 'gemini') {
        expect(url).toContain(':generateContent');
        expect(init?.headers).toHaveProperty('x-goog-api-key', 'test-gemini');
        expect(body.generationConfig.responseMimeType).toBe('application/json');
      }
    });
  it('does not expose provider error bodies or fall back to another vendor', async () => {
    const send = vi.fn<typeof fetch>(
      async () => new Response('secret api key and private answer', { status: 401 }),
    );
    const p = createReviewProvider(
      readEnv({
        MONGODB_URI: 'mongodb://localhost',
        AI_PROVIDER: 'inception',
        INCEPTION_API_KEY: 'test',
      }),
      send,
    )!;
    await expect(p.generate('a', 'b')).rejects.toMatchObject({
      message: 'PROVIDER_AUTH',
      retryable: false,
    });
    expect(send).toHaveBeenCalledTimes(1);
  });
  it('rejects incomplete, malformed and fabricated-evidence output', async () => {
    for (const data of [
      { choices: [{ finish_reason: 'length', message: { content: '{}' } }] },
      { choices: [{ finish_reason: 'stop', message: { content: '{"summary":"not enough"}' } }] },
    ]) {
      const p = createReviewProvider(
        readEnv({
          MONGODB_URI: 'mongodb://localhost',
          AI_PROVIDER: 'inception',
          INCEPTION_API_KEY: 'test',
        }),
        async () => Response.json(data),
      )!;
      await expect(p.generate('a', 'b')).rejects.toThrow();
    }
    expect(() => validateGrounding(feedback, 'different answer', [])).toThrow('UNGROUNDED_OUTPUT');
    expect(() =>
      validateGrounding(
        {
          ...feedback,
          issues: [{ issue: 'x', evidence: '', suggestion: 'y', sourceIds: ['made-up'] }],
        },
        'batching',
        [],
      ),
    ).toThrow('UNGROUNDED_OUTPUT');
  });
  it('requires only the selected key and rejects unknown provider names without leaking keys', () => {
    expect(() => readEnv({ MONGODB_URI: 'mongodb://localhost', AI_PROVIDER: 'inception' })).toThrow(
      'selected provider',
    );
    expect(() => readEnv({ MONGODB_URI: 'mongodb://localhost', AI_PROVIDER: 'typo' })).toThrow();
    expect(createReviewProvider(readEnv({ MONGODB_URI: 'mongodb://localhost' }))).toBeNull();
  });
  it('retrieves relevant bounded chunks with stable citations and avoids unrelated notes', () => {
    const attempt = {
      snapshot: {
        title: 'React batching',
        prompt: 'Explain React batching',
        objective: 'React state',
        rubric: 'React state',
      },
      answer: 'batching',
    } as AttemptDocument;
    const sources = retrieve(
      attempt,
      [
        {
          _id: 'a',
          spaceId: 's',
          title: 'React notes',
          text: 'React batches state updates. '.repeat(600),
          createdAt: new Date(),
          createdBy: 'u',
        },
        {
          _id: 'b',
          spaceId: 's',
          title: 'Cooking',
          text: 'How to bake bread',
          createdAt: new Date(),
          createdBy: 'u',
        },
      ],
      [],
    );
    expect(sources.length).toBeGreaterThan(0);
    expect(sources.length).toBeLessThanOrEqual(6);
    expect(sources.every((s) => s.id.startsWith('note:a:'))).toBe(true);
    expect(sources.reduce((n, s) => n + s.text.length, 0)).toBeLessThanOrEqual(9000);
  });
});
