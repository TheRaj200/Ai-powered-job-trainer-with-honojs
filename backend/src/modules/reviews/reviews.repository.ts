import type { RoadmapDocument } from '../roadmaps/roadmaps.model.js';
import { type Db, type MongoClient, type ClientSession } from 'mongodb';
import type { Env } from '../../config/env.js';
import type {
  SpaceActor,
  AttemptDocument,
  ReviewJobDocument,
  SpaceDocument,
  MembershipDocument,
} from '../spaces/spaces.model.js';
import type { UserDocument, SessionDocument } from '../auth/auth.model.js';
import type { AuditDocument } from '../admin/admin.model.js';
import type { ReferenceDocument, UsageDocument, ReviewResult } from './reviews.model.js';
import { requireSpaceAccess, requireWritable, canManage } from '../spaces/spaces.policy.js';
import { AppError } from '../../lib/errors.js';
import { randomToken } from '../../lib/crypto.js';

export class ReviewsRepository {
  readonly attempts;
  readonly jobs;
  readonly references;
  private users;
  private sessions;
  private spaces;
  private memberships;
  private audit;
  private usage;
  private roadmaps;
  constructor(
    private client: MongoClient,
    db: Db,
  ) {
    this.attempts = db.collection<AttemptDocument>('attempts');
    this.jobs = db.collection<ReviewJobDocument>('reviewJobs');
    this.references = db.collection<ReferenceDocument>('reviewReferences');
    this.users = db.collection<UserDocument>('users');
    this.sessions = db.collection<SessionDocument>('sessions');
    this.spaces = db.collection<SpaceDocument>('spaces');
    this.memberships = db.collection<MembershipDocument>('memberships');
    this.audit = db.collection<AuditDocument>('adminAudit');
    this.roadmaps = db.collection<RoadmapDocument>('roadmaps');
    this.usage = db.collection<UsageDocument>('reviewUsage');
  }
  async ensureIndexes() {
    await Promise.all([
      this.jobs.createIndex({ attemptId: 1 }, { unique: true }),
      this.jobs.createIndex({ status: 1, nextRunAt: 1, leaseUntil: 1 }),
      this.references.createIndex({ spaceId: 1, createdAt: -1 }),
      this.attempts.createIndex({ userId: 1, spaceId: 1, createdAt: -1 }),
      this.usage.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
  }
  private async atomic<T>(work: (s: ClientSession) => Promise<T>) {
    const s = this.client.startSession();
    try {
      return await s.withTransaction(() => work(s));
    } finally {
      await s.endSession();
    }
  }
  private async actor(a: SpaceActor, s: ClientSession) {
    const user = await this.users.findOne({ _id: a.userId, status: 'active' }, { session: s });
    const session = await this.sessions.findOne(
      { _id: a.sessionHash, userId: a.userId, expiresAt: { $gt: new Date() } },
      { session: s },
    );
    if (!user || !session) throw new AppError('SESSION_EXPIRED', 'Please sign in again.', 401);
    return user;
  }
  private async auditRead(
    a: SpaceActor,
    user: UserDocument,
    action: string,
    targetId: string,
    s: ClientSession,
  ) {
    if (user.role === 'admin')
      await this.audit.insertOne(
        {
          _id: randomToken(),
          actorId: user._id,
          action,
          targetId,
          requestId: a.requestId,
          createdAt: new Date(),
          reason: null,
          before: null,
          after: null,
        },
        { session: s },
      );
  }
  private async space(
    user: UserDocument,
    id: string,
    s: ClientSession,
    manage = false,
    write = false,
  ) {
    const space = write
      ? await this.spaces.findOneAndUpdate(
          { _id: id },
          { $inc: { revision: 1 } },
          { session: s, returnDocument: 'after' },
        )
      : await this.spaces.findOne({ _id: id }, { session: s });
    if (!space) throw new AppError('NOT_FOUND', 'Space not found.', 404);
    const membership = await this.memberships.findOne(
      { spaceId: id, userId: user._id },
      { session: s },
    );
    requireSpaceAccess(user, space, membership, manage);
    if (write) requireWritable(space);
    return space;
  }
  private async attempt(a: SpaceActor, id: string, s: ClientSession) {
    const user = await this.actor(a, s);
    const attempt = await this.attempts.findOne({ _id: id }, { session: s });
    if (!attempt || (attempt.userId !== user._id && user.role !== 'admin'))
      throw new AppError('NOT_FOUND', 'Submission not found.', 404);
    return { user, attempt };
  }
  async get(a: SpaceActor, id: string, enabled: boolean) {
    return this.atomic(async (s) => {
      const { user, attempt } = await this.attempt(a, id, s);
      const job = await this.jobs.findOne({ attemptId: id }, { session: s });
      await this.auditRead(a, user, 'review.read', id, s);
      const status = job?.status ?? 'unavailable';
      let eligible = false;
      if (enabled && ['failed', 'unavailable'].includes(status) && (job?.runs ?? 0) < 6) {
        const space = await this.spaces.findOne(
          { _id: attempt.spaceId, archived: false },
          { session: s },
        );
        const author = await this.users.findOne(
          { _id: attempt.userId, status: 'active' },
          { session: s },
        );
        const member = await this.memberships.findOne(
          { spaceId: attempt.spaceId, userId: attempt.userId, state: 'active' },
          { session: s },
        );
        eligible = !!(
          space &&
          author &&
          (canManage(author, space) || (space.mode === 'shared' && member))
        );
      }
      return {
        status,
        reason: job?.reason ?? null,
        provider: job?.provider ?? null,
        model: job?.model ?? null,
        feedback: attempt.review?.feedback ?? null,
        sources: attempt.review?.sources ?? [],
        canRetry: eligible,
      };
    });
  }
  async queue(a: SpaceActor, id: string) {
    return this.atomic(async (s) => {
      const { user, attempt } = await this.attempt(a, id, s);
      await this.space(user, attempt.spaceId, s, false, true);
      const job = await this.jobs.findOne({ attemptId: id }, { session: s });
      if (!job) throw new AppError('NOT_FOUND', 'Review job not found.', 404);
      if (job.status === 'completed' || job.status === 'queued' || job.status === 'processing')
        return;
      if ((job.runs ?? 0) >= 6)
        throw new AppError(
          'REVIEW_LIMIT',
          'This submission has reached its review attempt limit.',
          409,
        );
      await this.jobs.updateOne(
        { _id: job._id },
        { $set: { status: 'queued', reason: null, nextRunAt: new Date() } },
        { session: s },
      );
      await this.attempts.updateOne(
        { _id: id },
        { $set: { reviewStatus: 'queued' } },
        { session: s },
      );
      await this.auditRead(a, user, 'review.retry', id, s);
    });
  }
  async listReferences(a: SpaceActor, id: string) {
    return this.atomic(async (s) => {
      const user = await this.actor(a, s);
      const space = await this.space(user, id, s);
      const notes = await this.references
        .find({ spaceId: id }, { session: s })
        .sort({ createdAt: -1 })
        .limit(50)
        .toArray();
      await this.auditRead(a, user, 'references.read', id, s);
      return {
        references: notes.map((n) => ({
          id: n._id,
          title: n.title,
          text: n.text,
          createdAt: n.createdAt.toISOString(),
        })),
        canManage: canManage(user, space) && !space.archived,
      };
    });
  }
  async addReference(a: SpaceActor, id: string, input: { title: string; text: string }) {
    return this.atomic(async (s) => {
      const user = await this.actor(a, s);
      await this.space(user, id, s, true, true);
      if ((await this.references.countDocuments({ spaceId: id }, { session: s })) >= 50)
        throw new AppError(
          'REFERENCE_LIMIT',
          'Remove a reference before adding another (limit 50).',
          409,
        );
      await this.references.insertOne(
        { _id: randomToken(), spaceId: id, ...input, createdAt: new Date(), createdBy: user._id },
        { session: s },
      );
      await this.auditRead(a, user, 'reference.create', id, s);
    });
  }
  async removeReference(a: SpaceActor, id: string, noteId: string) {
    return this.atomic(async (s) => {
      const user = await this.actor(a, s);
      await this.space(user, id, s, true, true);
      await this.references.deleteOne({ _id: noteId, spaceId: id }, { session: s });
      await this.auditRead(a, user, 'reference.remove', id, s);
    });
  }
  async claim(provider: string, model: string, env: Env) {
    return this.atomic(async (s) => {
      const now = new Date();
      const job = await this.jobs.findOneAndUpdate(
        {
          $or: [
            { status: 'queued', nextRunAt: { $lte: now } },
            { status: 'processing', leaseUntil: { $lte: now } },
          ],
        },
        {
          $set: {
            status: 'processing',
            leaseToken: randomToken(),
            leaseUntil: new Date(Date.now() + env.AI_TIMEOUT_MS + 30000),
            provider,
            model,
          },
          $inc: { runs: 1 },
        },
        { session: s, returnDocument: 'after', sort: { createdAt: 1 } },
      );
      if (!job) return null;
      const attempt = await this.attempts.findOne({ _id: job.attemptId }, { session: s });
      const owner = await this.users.findOne({ _id: job.userId, status: 'active' }, { session: s });
      const space = attempt
        ? await this.spaces.findOne({ _id: attempt.spaceId, archived: false }, { session: s })
        : null;
      const member = attempt
        ? await this.memberships.findOne(
            { spaceId: attempt.spaceId, userId: job.userId, state: 'active' },
            { session: s },
          )
        : null;
      let blocked: string | null =
        !attempt ||
        !owner ||
        !space ||
        (!member && space.ownerId !== job.userId && owner.role !== 'admin')
          ? 'ACCESS_REVOKED'
          : (job.runs ?? 0) > 6
            ? 'REVIEW_LIMIT'
            : null;
      if (!blocked) {
        const day = new Date().toISOString().slice(0, 10);
        for (const [key, limit] of [
          ['global', env.AI_DAILY_REVIEWS_GLOBAL],
          [job.userId, env.AI_DAILY_REVIEWS_PER_USER],
        ] as const) {
          const counter = await this.usage.findOneAndUpdate(
            { _id: `${day}:${key}` },
            {
              $inc: { count: 1 },
              $setOnInsert: { expiresAt: new Date(Date.now() + 3 * 86400000) },
            },
            { upsert: true, session: s, returnDocument: 'after' },
          );
          if (!counter || counter.count > limit) blocked = 'DAILY_LIMIT';
        }
      }
      if (blocked) {
        await this.jobs.updateOne(
          { _id: job._id },
          { $set: { status: 'failed', reason: blocked } },
          { session: s },
        );
        await this.attempts.updateOne(
          { _id: job.attemptId },
          { $set: { reviewStatus: 'failed' } },
          { session: s },
        );
        return null;
      }
      await this.attempts.updateOne(
        { _id: job.attemptId },
        { $set: { reviewStatus: 'processing' } },
        { session: s },
      );
      return { job, attempt: attempt! };
    });
  }
  async context(attempt: AttemptDocument) {
    const notes = await this.references
      .find({ spaceId: attempt.spaceId })
      .sort({ createdAt: -1 })
      .limit(50)
      .toArray();
    const history = await this.attempts
      .find({
        userId: attempt.userId,
        spaceId: attempt.spaceId,
        _id: { $ne: attempt._id },
        createdAt: { $lt: attempt.createdAt },
      })
      .sort({ createdAt: -1 })
      .limit(30)
      .toArray();
    const roadmap = await this.roadmaps.findOne(
      { _id: attempt.spaceId },
      { projection: { materials: 1 } },
    );
    const materialNotes: ReferenceDocument[] = (roadmap?.materials ?? [])
      .filter((m) => m.text)
      .slice(0, 20)
      .map((m) => ({
        _id: m.id,
        spaceId: attempt.spaceId,
        title: m.title,
        text: m.text,
        createdAt: new Date(m.createdAt),
        createdBy: '',
      }));
    return { notes: [...notes, ...materialNotes], history };
  }
  async finish(
    job: ReviewJobDocument,
    result: ReviewResult | null,
    reason: string | null,
    retryable = false,
  ) {
    return this.atomic(async (s) => {
      const status = result ? 'completed' : retryable && (job.runs ?? 0) < 3 ? 'queued' : 'failed';
      const updated = await this.jobs.updateOne(
        { _id: job._id, status: 'processing', leaseToken: job.leaseToken },
        {
          $set: {
            status,
            reason,
            nextRunAt: new Date(Date.now() + Math.min(60000, 10000 * 2 ** (job.runs ?? 1))),
          },
        },
        { session: s },
      );
      if (!updated.matchedCount) return false;
      await this.attempts.updateOne(
        { _id: job.attemptId },
        { $set: { reviewStatus: status, ...(result ? { review: result } : {}) } },
        { session: s },
      );
      return true;
    });
  }
}
