import type { AuthContext } from '../auth/auth.service.js';
import type { Env } from '../../config/env.js';
import { AIError, type ReviewProvider } from '../../integrations/ai/provider.js';
import { AppError } from '../../lib/errors.js';
import type { ReviewsRepository } from './reviews.repository.js';
import { retrieve, validateGrounding, REVIEW_SYSTEM, REVIEW_PROMPT_VERSION } from './retrieval.js';
export class ReviewsService {
  constructor(
    private repository: ReviewsRepository,
    private provider: ReviewProvider | null,
    private env: Env,
  ) {}
  private actor(auth: AuthContext | null, requestId: string) {
    if (!auth) throw new AppError('SESSION_EXPIRED', 'Please sign in.', 401);
    return { userId: auth.user._id, sessionHash: auth.session._id, requestId };
  }
  get(auth: AuthContext | null, r: string, id: string) {
    return this.repository.get(this.actor(auth, r), id, !!this.provider);
  }
  retry(auth: AuthContext | null, r: string, id: string) {
    if (!this.provider) throw new AppError('AI_UNAVAILABLE', 'AI reviews are not configured.', 503);
    return this.repository.queue(this.actor(auth, r), id);
  }
  references(auth: AuthContext | null, r: string, id: string) {
    return this.repository.listReferences(this.actor(auth, r), id);
  }
  addReference(
    auth: AuthContext | null,
    r: string,
    id: string,
    input: { title: string; text: string },
  ) {
    return this.repository.addReference(this.actor(auth, r), id, input);
  }
  removeReference(auth: AuthContext | null, r: string, id: string, noteId: string) {
    return this.repository.removeReference(this.actor(auth, r), id, noteId);
  }
  async runOnce() {
    if (!this.provider) return;
    const claimed = await this.repository.claim(this.provider.name, this.provider.model, this.env);
    if (!claimed) return;
    const { job, attempt } = claimed;
    try {
      const { notes, history } = await this.repository.context(attempt);
      const sources = retrieve(attempt, notes, history);
      const feedback = validateGrounding(
        await this.provider.generate(
          REVIEW_SYSTEM,
          JSON.stringify({ question: attempt.snapshot, answer: attempt.answer, sources }),
        ),
        attempt.answer,
        sources,
      );
      await this.repository.finish(
        job,
        { feedback, sources, promptVersion: REVIEW_PROMPT_VERSION, completedAt: new Date() },
        null,
      );
    } catch (error) {
      const failure = error instanceof AIError ? error : new AIError('REVIEW_FAILED', true);
      await this.repository.finish(job, null, failure.code, failure.retryable);
    }
  }
  start(onError: () => void) {
    let stopped = false;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let current: Promise<void> = Promise.resolve();
    const tick = () => {
      current = this.runOnce()
        .catch(onError)
        .finally(() => {
          if (!stopped) {
            timer = setTimeout(tick, 3000);
            timer.unref();
          }
        });
    };
    if (this.provider) tick();
    return async () => {
      stopped = true;
      if (timer) clearTimeout(timer);
      await current;
    };
  }
}
