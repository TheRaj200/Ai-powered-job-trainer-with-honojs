import type { ClientSession, Db, MongoClient } from 'mongodb';
import type {
  MaterialInput,
  RoadmapIntake,
  RoadmapPlan,
  RoadmapState,
} from '@interview-trainer/contracts';
import type { RoadmapDocument } from './roadmaps.model.js';
import type {
  SpaceActor,
  SpaceDocument,
  MembershipDocument,
  MilestoneDocument,
  TaskDocument,
  TaskVersionDocument,
} from '../spaces/spaces.model.js';
import type { SessionDocument, UserDocument } from '../auth/auth.model.js';
import type { AuditDocument } from '../admin/admin.model.js';
import { requireSpaceAccess, requireWritable } from '../spaces/spaces.policy.js';
import { randomToken } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';
import { validatePlan } from './planning.js';

const initial = (id: string): RoadmapDocument => ({
  _id: id,
  revision: 0,
  materials: [],
  intake: null,
  plan: null,
  status: 'idle',
  error: null,
  provider: null,
  model: null,
  activePlanId: null,
});
export class RoadmapsRepository {
  private states;
  constructor(
    private client: MongoClient,
    private db: Db,
  ) {
    this.states = db.collection<RoadmapDocument>('roadmaps');
  }
  async ensureIndexes() {
    await this.states.createIndex({ status: 1, leaseUntil: 1 });
    await this.db
      .collection('roadmapUsage')
      .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 });
  }
  private async atomic<T>(fn: (s: ClientSession) => Promise<T>) {
    const s = this.client.startSession();
    try {
      return await s.withTransaction(() => fn(s));
    } finally {
      await s.endSession();
    }
  }
  private async access(a: SpaceActor, id: string, s: ClientSession, write: boolean) {
    const user = await this.db
      .collection<UserDocument>('users')
      .findOne({ _id: a.userId, status: 'active' }, { session: s });
    const login = await this.db
      .collection<SessionDocument>('sessions')
      .findOne(
        { _id: a.sessionHash, userId: a.userId, expiresAt: { $gt: new Date() } },
        { session: s },
      );
    if (!user || !login) throw new AppError('SESSION_EXPIRED', 'Please sign in again.', 401);
    const spaces = this.db.collection<SpaceDocument>('spaces');
    const space = write
      ? await spaces.findOneAndUpdate(
          { _id: id },
          { $inc: { revision: 1 } },
          { session: s, returnDocument: 'after' },
        )
      : await spaces.findOne({ _id: id }, { session: s });
    if (!space) throw new AppError('NOT_FOUND', 'Space not found.', 404);
    const member = await this.db
      .collection<MembershipDocument>('memberships')
      .findOne({ spaceId: id, userId: a.userId }, { session: s });
    requireSpaceAccess(user, space, member, write);
    if (write) requireWritable(space);
    if (user.role === 'admin')
      await this.db.collection<AuditDocument>('adminAudit').insertOne(
        {
          _id: randomToken(),
          actorId: user._id,
          targetId: id,
          action: write ? 'roadmap.write' : 'roadmap.read',
          requestId: a.requestId,
          createdAt: new Date(),
          reason: null,
          before: null,
          after: null,
        },
        { session: s },
      );
    return space;
  }
  private public(d: RoadmapDocument): RoadmapState {
    const { _id, jobActor, lease, leaseUntil, generations, generationDay, ...state } = d;
    return state;
  }
  async get(a: SpaceActor, id: string) {
    return this.atomic(async (s) => {
      await this.access(a, id, s, false);
      return this.public((await this.states.findOne({ _id: id }, { session: s })) ?? initial(id));
    });
  }
  private async change(
    a: SpaceActor,
    id: string,
    revision: number,
    fn: (d: RoadmapDocument, space: SpaceDocument, s: ClientSession) => Promise<void>,
  ) {
    return this.atomic(async (s) => {
      const space = await this.access(a, id, s, true);
      const d = (await this.states.findOne({ _id: id }, { session: s })) ?? initial(id);
      if (d.revision !== revision)
        throw new AppError(
          'VERSION_CONFLICT',
          'This plan changed in another tab. Reload before editing.',
          409,
        );
      if (d.status === 'queued' || d.status === 'processing')
        throw new AppError(
          'PLAN_BUSY',
          'Wait for generation to finish before changing inputs.',
          409,
        );
      await fn(d, space, s);
      d.revision++;
      await this.states.replaceOne({ _id: id }, d, { session: s, upsert: true });
      return this.public(d);
    });
  }
  material(
    a: SpaceActor,
    id: string,
    revision: number,
    input: MaterialInput | null,
    removeId?: string,
  ) {
    return this.change(a, id, revision, async (d) => {
      if (input) {
        if (
          d.materials.some(
            (m) => m.kind === input.kind && m.text === input.text && m.url === input.url,
          )
        )
          throw new AppError('DUPLICATE_MATERIAL', 'This material is already in the library.', 409);
        if (
          d.materials.length >= 20 ||
          d.materials.reduce((n, m) => n + m.text.length, 0) + input.text.length > 24000
        )
          throw new AppError(
            'MATERIAL_LIMIT',
            'Use up to 20 sources and 24,000 text characters per planning window.',
            409,
          );
        d.materials.push({ ...input, id: randomToken(), createdAt: new Date().toISOString() });
      } else d.materials = d.materials.filter((m) => m.id !== removeId);
      // A source change invalidates the draft, never the previously activated tasks.
      d.plan = null;
      d.status = 'idle';
      d.error = null;
    });
  }
  save(
    a: SpaceActor,
    id: string,
    revision: number,
    intake: RoadmapIntake,
    plan: RoadmapPlan | null,
  ) {
    return this.change(a, id, revision, async (d, space) => {
      this.checkIntake(intake, space);
      if (plan) validatePlan(plan, intake, d.materials);
      d.intake = intake;
      d.plan = plan;
      d.status = plan ? 'ready' : 'idle';
      d.error = null;
    });
  }
  private checkIntake(intake: RoadmapIntake, space: SpaceDocument) {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: space.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (intake.startDate < today || intake.endDate > space.targetDate)
      throw new AppError(
        'INVALID_SCHEDULE',
        'Choose a future planning window within the space target date.',
        400,
      );
  }
  queue(a: SpaceActor, id: string, revision: number) {
    return this.change(a, id, revision, async (d, space, s) => {
      if (!d.intake)
        throw new AppError('INTAKE_REQUIRED', 'Save your goal and availability first.', 400);
      this.checkIntake(d.intake, space);
      if (!d.materials.some((m) => m.text) && !d.intake.allowAdditions)
        throw new AppError(
          'MATERIAL_REQUIRED',
          'Paste source text or allow AI practice additions.',
          400,
        );
      const day = new Date().toISOString().slice(0, 10);
      for (const [key, limit] of [
        [`user:${a.userId}`, 5],
        ['global', 50],
      ] as const) {
        const count = await this.db
          .collection<{ _id: string; count: number; expiresAt: Date }>('roadmapUsage')
          .findOneAndUpdate(
            { _id: `${day}:${key}` },
            { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date(Date.now() + 172800000) } },
            { upsert: true, returnDocument: 'after', session: s },
          );
        if (!count || count.count > limit)
          throw new AppError(
            'AI_LIMIT',
            'Daily roadmap generation limit reached. Try tomorrow.',
            429,
          );
      }
      d.status = 'queued';
      d.error = null;
      d.jobActor = a;
    });
  }
  async claim() {
    // A lost worker does not silently bill again. Mark the job retryable by the creator.
    await this.states.updateMany(
      { status: 'processing', leaseUntil: { $lt: new Date() } },
      {
        $set: {
          status: 'failed',
          error: 'Generation was interrupted. Your inputs are saved; generate again to retry.',
        },
        $inc: { revision: 1 },
      },
    );
    return this.states.findOneAndUpdate(
      { status: 'queued' },
      {
        $set: {
          status: 'processing',
          lease: randomToken(),
          leaseUntil: new Date(Date.now() + 300000),
        },
      },
      { returnDocument: 'after' },
    );
  }
  async generationContext(d: RoadmapDocument) {
    return this.atomic((s) => this.access(d.jobActor!, d._id, s, true));
  }
  async finish(d: RoadmapDocument, plan: RoadmapPlan, provider: string, model: string) {
    return this.atomic(async (s) => {
      const space = await this.access(d.jobActor!, d._id, s, true);
      this.checkIntake(d.intake!, space);
      validatePlan(plan, d.intake!, d.materials);
      await this.states.updateOne(
        { _id: d._id, status: 'processing', lease: d.lease },
        { $set: { plan, status: 'ready', error: null, provider, model }, $inc: { revision: 1 } },
        { session: s },
      );
    });
  }
  async fail(d: RoadmapDocument, message: string) {
    await this.states.updateOne(
      { _id: d._id, status: 'processing', lease: d.lease },
      { $set: { status: 'failed', error: message }, $inc: { revision: 1 } },
    );
  }
  async activate(a: SpaceActor, id: string, revision: number) {
    // Same activation retry is a no-op, including after the response was lost.
    const current = await this.get(a, id);
    if (current.status === 'active' && current.revision === revision + 1) {
      await this.atomic((s) => this.access(a, id, s, true));
      return current;
    }
    return this.change(a, id, revision, async (d, space, s) => {
      if (d.status !== 'ready' || !d.plan || !d.intake)
        throw new AppError('PLAN_NOT_READY', 'Save and review a draft before activation.', 409);
      this.checkIntake(d.intake, space);
      validatePlan(d.plan, d.intake, d.materials);
      const tasks = this.db.collection<TaskDocument>('tasks');
      const milestones = this.db.collection<MilestoneDocument>('milestones');
      const count = d.plan.weeks.reduce((n, w) => n + w.tasks.length, 0);
      if (
        (await tasks.countDocuments({ spaceId: id }, { session: s })) + count > 500 ||
        (await milestones.countDocuments({ spaceId: id }, { session: s })) + d.plan.weeks.length >
          100
      )
        throw new AppError(
          'PLAN_LIMIT',
          'This space has reached its task or milestone limit.',
          409,
        );
      const snapshots = this.db.collection<{
        _id: string;
        spaceId: string;
        state: RoadmapState;
        taskIds: string[];
        createdAt: Date;
      }>('roadmapVersions');
      if (d.activePlanId) {
        const old = await snapshots.findOne({ _id: d.activePlanId, spaceId: id }, { session: s });
        if (old)
          await tasks.updateMany(
            { _id: { $in: old.taskIds }, spaceId: id },
            { $set: { archived: true } },
            { session: s },
          );
      }
      const taskIds: string[] = [];
      for (const week of d.plan.weeks) {
        const milestoneId = randomToken();
        await milestones.insertOne(
          {
            _id: milestoneId,
            spaceId: id,
            title: week.title,
            startDate: week.startDate,
            endDate: week.endDate,
          },
          { session: s },
        );
        for (const task of week.tasks) {
          const taskId = randomToken();
          taskIds.push(taskId);
          await tasks.insertOne(
            { _id: taskId, spaceId: id, version: 1, archived: false, createdAt: new Date() },
            { session: s },
          );
          await this.db.collection<TaskVersionDocument>('taskVersions').insertOne(
            {
              _id: randomToken(),
              taskId,
              spaceId: id,
              version: 1,
              createdAt: new Date(),
              actorId: a.userId,
              provenance: {
                origin: task.origin,
                reason: task.reason,
                sources: task.sourceIds.map((sourceId) => {
                  const source = d.materials.find((m) => m.id === sourceId)!;
                  return { id: source.id, title: source.title, url: source.url };
                }),
              },
              milestoneId,
              title: task.title,
              prompt: task.prompt,
              objective: task.objective,
              rubric: task.rubric,
              estimatedMinutes: task.estimatedMinutes,
              scheduledDate: task.scheduledDate,
            },
            { session: s },
          );
        }
      }
      d.activePlanId = randomToken();
      d.status = 'active';
      await snapshots.insertOne(
        { _id: d.activePlanId, spaceId: id, state: this.public(d), taskIds, createdAt: new Date() },
        { session: s },
      );
    });
  }
}
