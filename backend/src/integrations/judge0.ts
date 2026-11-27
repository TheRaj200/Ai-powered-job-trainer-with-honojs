import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import type { SampleResult } from '@interview-trainer/contracts';
import type { Env } from '../config/env.js';
export interface CodeRunner {
  run(code: string, samples: { input: string; output: string }[]): Promise<SampleResult[]>;
}
const responseSchema = z.object({
  status: z.object({ id: z.number().int() }),
  stdout: z.string().nullable().optional(),
  stderr: z.string().nullable().optional(),
  compile_output: z.string().nullable().optional(),
});
const normalize = (text: string) => text.replace(/\r\n/g, '\n').replace(/\n$/, '');
export function createCodeRunner(env: Env, send: typeof fetch = fetch): CodeRunner | null {
  if (env.CODE_RUNNER !== 'judge0') return null;
  const base = env.JUDGE0_URL!.replace(/\/$/, '');
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (env.JUDGE0_AUTH_TOKEN) headers['X-Auth-Token'] = env.JUDGE0_AUTH_TOKEN;
  if (env.JUDGE0_RAPIDAPI_KEY) {
    headers['X-RapidAPI-Key'] = env.JUDGE0_RAPIDAPI_KEY;
    headers['X-RapidAPI-Host'] = new URL(base).hostname;
  }
  return {
    async run(code, samples) {
      const signal = AbortSignal.timeout(60000);
      async function request(path: string, body?: unknown): Promise<unknown> {
        const response = await send(base + path, {
          method: body ? 'POST' : 'GET',
          headers,
          redirect: 'error',
          signal,
          ...(body ? { body: JSON.stringify(body) } : {}),
        });
        if (!response.ok || !response.body) {
          await response.body?.cancel();
          throw new Error('RUNNER_UNAVAILABLE');
        }
        const reader = response.body.getReader();
        const chunks: Uint8Array[] = [];
        let size = 0;
        try {
          while (true) {
            const chunk = await reader.read();
            if (chunk.done) break;
            size += chunk.value.length;
            if (size > 128 * 1024) throw new Error('RUNNER_OUTPUT_LIMIT');
            chunks.push(chunk.value);
          }
        } finally {
          await reader.cancel();
        }
        return JSON.parse(Buffer.concat(chunks).toString('utf8'));
      }
      const decode = (value: string | null | undefined) => {
        const decoded = value ? Buffer.from(value, 'base64').toString('utf8') : '';
        if (decoded.length > 8000) throw new Error('RUNNER_OUTPUT_LIMIT');
        return decoded;
      };
      const results: SampleResult[] = [];
      for (const sample of samples) {
        const { token } = z.object({ token: z.uuid() }).parse(
          await request('/submissions?base64_encoded=true&wait=false', {
            source_code: Buffer.from(code).toString('base64'),
            stdin: Buffer.from(sample.input).toString('base64'),
            language_id: env.JUDGE0_JAVASCRIPT_ID,
            cpu_time_limit: 2,
            cpu_extra_time: 0.5,
            wall_time_limit: 5,
            memory_limit: 128000,
            max_processes_and_or_threads: 64,
            max_file_size: 64,
            enable_network: false,
            number_of_runs: 1,
          }),
        );
        while (true) {
          const result = responseSchema.parse(
            await request(
              `/submissions/${token}?base64_encoded=true&fields=status,stdout,stderr,compile_output`,
            ),
          );
          const status = result.status.id;
          if (status === 1 || status === 2) {
            await delay(500, undefined, { signal });
            continue;
          }
          if (status < 3 || status > 12) throw new Error('RUNNER_FAILED');
          const stdout = decode(result.stdout);
          const stderr = decode(result.compile_output || result.stderr);
          results.push({
            stdout,
            stderr,
            status:
              status === 3
                ? normalize(stdout) === normalize(sample.output)
                  ? 'passed'
                  : 'wrong_output'
                : status === 4
                  ? 'wrong_output'
                  : status === 5
                    ? 'timeout'
                    : status === 6
                      ? 'compile_error'
                      : 'runtime_error',
          });
          break;
        }
      }
      return results;
    },
  };
}
