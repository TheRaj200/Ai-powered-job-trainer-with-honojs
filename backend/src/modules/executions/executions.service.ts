import type { Logger } from 'pino';
import type { RunInput } from '@interview-trainer/contracts';
import type { CodeRunner } from '../../integrations/judge0.js';
import type { ExecutionsRepository } from './executions.repository.js';
import type { AuthContext } from '../auth/auth.service.js';
import { AppError } from '../../lib/errors.js';
export class ExecutionsService {
  constructor(
    private repository: ExecutionsRepository,
    private runner: CodeRunner | null,
    private limits: { user: number; global: number },
    private logger: Logger,
  ) {}
  private actor(auth: AuthContext | null, requestId: string) {
    if (!auth) throw new AppError('SESSION_EXPIRED', 'Please sign in again.', 401);
    return { userId: auth.user._id, sessionHash: auth.session._id, requestId };
  }
  async latest(auth: AuthContext | null, r: string, space: string, task: string, member?: string) {
    return {
      enabled: !!this.runner,
      latest: await this.repository.latest(this.actor(auth, r), space, task, member),
    };
  }
  enqueue(auth: AuthContext | null, r: string, space: string, task: string, input: RunInput) {
    if (!this.runner)
      throw new AppError(
        'RUNNER_DISABLED',
        'Code execution is not configured yet. You can still save and submit for AI review.',
        503,
      );
    return this.repository.enqueue(this.actor(auth, r), space, task, input, this.limits);
  }
  async runOnce() {
    const job = await this.repository.claim();
    if (!job) return;
    try {
      if (!this.runner) throw new Error('RUNNER_DISABLED');
      await this.repository.authorizeDispatch(job);
      const results = await this.runner.run(job.code, job.samples);
      await this.repository.finish(job, results, null);
      this.logger.info({ executionId: job._id }, 'Code samples completed');
    } catch (error) {
      const messages: Record<string, string> = {
        RUNNER_DISABLED: 'Code runner is not configured. Save or submit for AI review.',
        RUNNER_OUTPUT_LIMIT: 'Output exceeded the run limit. Reduce printed output and try again.',
        RUNNER_UNAVAILABLE: 'Runner is unavailable. Your code is unchanged; try again shortly.',
        RUNNER_FAILED: 'Runner could not execute this code. Try again shortly.',
      };
      const message =
        error instanceof AppError
          ? error.message
          : error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError')
            ? 'Runner did not finish within one minute. Try again shortly.'
            : error instanceof Error
              ? messages[error.message]
              : undefined;
      await this.repository.finish(
        job,
        [],
        message ?? 'Run could not complete. Your code is unchanged; try again shortly.',
      );
      this.logger.warn({ executionId: job._id, code: 'EXECUTION_FAILED' }, 'Code run failed');
    }
  }
  start(onError: () => void) {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current = Promise.resolve();
    const tick = () => {
      current = this.runOnce()
        .catch(onError)
        .finally(() => {
          if (!stopped) {
            timer = setTimeout(tick, this.runner ? 2000 : 30000);
            timer.unref();
          }
        });
    };
    tick();
    return async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      await current;
    };
  }
}
