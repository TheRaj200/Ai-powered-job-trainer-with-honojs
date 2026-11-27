import { describe, expect, it, vi } from 'vitest';
import { createCodeRunner } from './judge0.js';
import { readEnv } from '../config/env.js';
const config = {
  MONGODB_URI: 'mongodb://localhost/test',
  CODE_RUNNER: 'judge0',
  JUDGE0_URL: 'https://runner.example',
  JUDGE0_JAVASCRIPT_ID: '102',
};
const token = '3c4a04b0-0275-4b72-bc47-f2dd68e62116';
const encoded = (s: string) => Buffer.from(s).toString('base64');
describe('isolated Judge0 adapter', () => {
  it('requires explicit configuration and never chooses an implicit runtime', () => {
    expect(createCodeRunner(readEnv({ MONGODB_URI: config.MONGODB_URI }))).toBeNull();
    expect(() => readEnv({ ...config, JUDGE0_JAVASCRIPT_ID: undefined })).toThrow();
    expect(() => readEnv({ ...config, JUDGE0_URL: 'http://runner.example' })).toThrow();
  });
  it.each([
    [3, '5\n', 'passed'],
    [3, '6\n', 'wrong_output'],
    [3, '5 \n', 'wrong_output'],
    [5, '', 'timeout'],
    [6, '', 'compile_error'],
    [11, '', 'runtime_error'],
  ] as const)(
    'maps status %s/output %s to %s and sends hard bounds',
    async (status, stdout, verdict) => {
      const send = vi
        .fn<typeof fetch>()
        .mockResolvedValueOnce(Response.json({ token }))
        .mockResolvedValueOnce(
          Response.json({
            status: { id: status },
            stdout: encoded(stdout),
            stderr: encoded('example'),
          }),
        );
      const runner = createCodeRunner(readEnv(config), send)!;
      expect(
        (await runner.run('console.log(5);', [{ input: '2 3', output: '5' }]))[0]?.status,
      ).toBe(verdict);
      const init = send.mock.calls[0]![1]!;
      expect(JSON.parse(String(init.body))).toMatchObject({
        language_id: 102,
        enable_network: false,
        cpu_time_limit: 2,
        wall_time_limit: 5,
        memory_limit: 128000,
        max_file_size: 64,
        source_code: encoded('console.log(5);'),
      });
      expect(init.redirect).toBe('error');
      expect(send.mock.calls[0]![0]).toContain('wait=false');
    },
  );
  it('polls queued jobs and rejects oversized output and service errors', async () => {
    const send = vi
      .fn<typeof fetch>()
      .mockResolvedValueOnce(Response.json({ token }))
      .mockResolvedValueOnce(Response.json({ status: { id: 1 } }))
      .mockResolvedValueOnce(
        Response.json({ status: { id: 3 }, stdout: encoded('x'.repeat(8001)) }),
      );
    await expect(
      createCodeRunner(readEnv(config), send)!.run('x', [{ input: '', output: '' }]),
    ).rejects.toThrow('OUTPUT_LIMIT');
    expect(send).toHaveBeenCalledTimes(3);
    await expect(
      createCodeRunner(
        readEnv(config),
        vi.fn<typeof fetch>().mockResolvedValue(new Response('', { status: 503 })),
      )!.run('x', [{ input: '', output: '' }]),
    ).rejects.toThrow('UNAVAILABLE');
  });
});
