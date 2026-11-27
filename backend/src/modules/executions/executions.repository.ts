import { type MongoClient, type Db, type ClientSession } from 'mongodb';
import type { RunInput, SampleResult } from '@interview-trainer/contracts';
import type { ExecutionDocument } from './executions.model.js';
import type {
  SpaceActor,
  SpaceDocument,
  MembershipDocument,
  TaskDocument,
  TaskVersionDocument,
} from '../spaces/spaces.model.js';
import type { SessionDocument, UserDocument } from '../auth/auth.model.js';
import type { AuditDocument } from '../admin/admin.model.js';
import { requireSpaceAccess, requireWritable } from '../spaces/spaces.policy.js';
import { AppError } from '../../lib/errors.js';
import { randomToken, hashToken } from '../../lib/crypto.js';

export class ExecutionsRepository {
  readonly jobs;
  private usage;
  constructor(
    private client: MongoClient,
    private db: Db,
  ) {
    this.jobs = db.collection<ExecutionDocument>('executions');
    this.usage = db.collection<{ _id: string; count: number; expiresAt: Date }>('executionUsage');
  }
  async ensureIndexes() {
    await Promise.all([
      this.jobs.createIndex({ userId: 1, idempotencyKey: 1 }, { unique: true }),
      this.jobs.createIndex({ spaceId: 1, taskId: 1, userId: 1, createdAt: -1 }),
      this.jobs.createIndex({ status: 1, createdAt: 1 }),
      this.jobs.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.usage.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
  }
  private async atomic<T>(fn: (session: ClientSession) => Promise<T>) {
    const session = this.client.startSession();
    try {
      return await session.withTransaction(() => fn(session));
    } finally {
      await session.endSession();
    }
  }
  private async access(actor: SpaceActor, spaceId: string, session: ClientSession, write = false) {
    const login = await this.db
      .collection<SessionDocument>('sessions')
      .findOne(
        { _id: actor.sessionHash, userId: actor.userId, expiresAt: { $gt: new Date() } },
        { session },
      );
    const user = await this.db
      .collection<UserDocument>('users')
      .findOne({ _id: actor.userId, status: 'active' }, { session });
    if (!login || !user) throw new AppError('SESSION_EXPIRED', 'Please sign in again.', 401);
    const spaces = this.db.collection<SpaceDocument>('spaces');
    const space = write
      ? await spaces.findOneAndUpdate(
          { _id: spaceId },
          { $inc: { revision: 1 } },
          { session, returnDocument: 'after' },
        )
      : await spaces.findOne({ _id: spaceId }, { session });
    if (!space) throw new AppError('NOT_FOUND', 'Space not found.', 404);
    const membership = await this.db
      .collection<MembershipDocument>('memberships')
      .findOne({ spaceId, userId: user._id }, { session });
    requireSpaceAccess(user, space, membership);
    if (write) requireWritable(space);
    if (user.role === 'admin')
      await this.db.collection<AuditDocument>('adminAudit').insertOne(
        {
          _id: randomToken(),
          actorId: user._id,
          action: write ? 'execution.create' : 'execution.read',
          targetId: spaceId,
          requestId: actor.requestId,
          createdAt: new Date(),
          reason: null,
          before: null,
          after: null,
        },
        { session },
      );
    return user;
  }
  public(job: ExecutionDocument) {
    return {
      id: job._id,
      version: job.version,
      code: job.code,
      samples: job.samples,
      status: job.status,
      results: job.results,
      error: job.error,
      createdAt: job.createdAt.toISOString(),
    };
  }
  async latest(actor: SpaceActor, spaceId: string, taskId: string, memberId = actor.userId) {
    return this.atomic(async (session) => {
      const user = await this.access(actor, spaceId, session);
      if (memberId !== user._id && user.role !== 'admin')
        throw new AppError('FORBIDDEN', 'Runs are private to their author.', 403);
      const job = await this.jobs.findOne(
        { spaceId, taskId, userId: memberId, expiresAt: { $gt: new Date() } },
        { session, sort: { createdAt: -1, _id: -1 } },
      );
      return job ? this.public(job) : null;
    });
  }
  async enqueue(
    actor: SpaceActor,
    spaceId: string,
    taskId: string,
    input: RunInput,
    limits: { user: number; global: number },
  ) {
    return this.atomic(async (session) => {
      await this.access(actor, spaceId, session, true);
      const hash = hashToken(JSON.stringify([spaceId, taskId, input.version, input.code]));
      const existing = await this.jobs.findOne(
        { userId: actor.userId, idempotencyKey: input.idempotencyKey },
        { session },
      );
      if (existing) {
        if (existing.hash !== hash)
          throw new AppError(
            'IDEMPOTENCY_CONFLICT',
            'This run key belongs to different code.',
            409,
          );
        return this.public(existing);
      }
      const task = await this.db
        .collection<TaskDocument>('tasks')
        .findOne({ _id: taskId, spaceId }, { session });
      if (!task) throw new AppError('NOT_FOUND', 'Task not found.', 404);
      if (task.archived || task.version !== input.version)
        throw new AppError(
          'VERSION_CONFLICT',
          'Task changed or was archived. Save a copy of your code and reload.',
          409,
        );
      const version = await this.db
        .collection<TaskVersionDocument>('taskVersions')
        .findOne({ taskId, version: input.version }, { session });
      if (!version?.coding)
        throw new AppError('NOT_CODING', 'Only coding tasks can run samples.', 400);
      if (
        await this.jobs.findOne(
          { userId: actor.userId, status: { $in: ['queued', 'processing'] } },
          { session },
        )
      )
        throw new AppError('RUN_PENDING', 'Wait for your current run to finish.', 409);
      const now = new Date();
      for (const [key, max] of [
        ['global', limits.global],
        [actor.userId, limits.user],
      ] as const) {
        const usage = await this.usage.findOneAndUpdate(
          { _id: `${now.toISOString().slice(0, 10)}:${key}` },
          {
            $inc: { count: 1 },
            $setOnInsert: { expiresAt: new Date(now.getTime() + 2 * 86400000) },
          },
          { session, upsert: true, returnDocument: 'after' },
        );
        if (!usage || usage.count > max)
          throw new AppError(
            'RUN_LIMIT',
            'Daily code-run limit reached. Try again tomorrow (UTC).',
            429,
          );
      }
      const job: ExecutionDocument = {
        _id: randomToken(),
        spaceId,
        taskId,
        userId: actor.userId,
        actor,
        version: input.version,
        code: input.code,
        samples: version.coding.samples,
        idempotencyKey: input.idempotencyKey,
        hash,
        status: 'queued',
        results: [],
        error: null,
        createdAt: now,
        expiresAt: new Date(now.getTime() + 7 * 86400000),
      };
      await this.jobs.insertOne(job, { session });
      return this.public(job);
    });
  }
  async claim() {
    const now = new Date();
    await this.jobs.updateMany(
      {
        $or: [
          { status: 'processing', leaseUntil: { $lt: now } },
          { status: 'queued', createdAt: { $lt: new Date(now.getTime() - 300000) } },
        ],
      },
      {
        $set: {
          status: 'failed',
          error: 'Run interrupted or expired. Run samples again when the service is available.',
        },
      },
    );
    return this.jobs.findOneAndUpdate(
      { status: 'queued' },
      {
        $set: {
          status: 'processing',
          leaseToken: randomToken(),
          leaseUntil: new Date(now.getTime() + 120000),
        },
      },
      { returnDocument: 'after', sort: { createdAt: 1 } },
    );
  }
  async authorizeDispatch(job: ExecutionDocument) {
    await this.atomic(async (session) => {
      await this.access(job.actor, job.spaceId, session, true);
      const task = await this.db
        .collection<TaskDocument>('tasks')
        .findOne(
          { _id: job.taskId, spaceId: job.spaceId, archived: false, version: job.version },
          { session },
        );
      if (!task) throw new AppError('VERSION_CONFLICT', 'Task changed before execution.', 409);
    });
  }
  async finish(job: ExecutionDocument, results: SampleResult[], error: string | null) {
    await this.jobs.updateOne(
      {
        _id: job._id,
        status: 'processing',
        leaseToken: job.leaseToken,
        leaseUntil: { $gt: new Date() },
      },
      { $set: { status: error ? 'failed' : 'completed', results, error } },
    );
  }
}
