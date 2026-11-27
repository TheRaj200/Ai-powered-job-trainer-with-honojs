import { type MongoClient, type Db, type ClientSession, MongoServerError } from 'mongodb';
import type {
  CreateSpace,
  CreateMilestone,
  CreateTask,
  EditTask,
  SaveDraft,
  SubmitAnswer,
} from '@interview-trainer/contracts';
import type { UserDocument, SessionDocument } from '../auth/auth.model.js';
import type { AuditDocument } from '../admin/admin.model.js';
import type {
  SpaceDocument,
  MembershipDocument,
  MilestoneDocument,
  TaskDocument,
  TaskVersionDocument,
  DraftDocument,
  AttemptDocument,
  InvitationDocument,
  ReviewJobDocument,
  SpaceActor,
} from './spaces.model.js';
import { canManage, requireSpaceAccess, requireWritable } from './spaces.policy.js';
import { AppError } from '../../lib/errors.js';
import { hashToken, randomToken } from '../../lib/crypto.js';

export class SpacesRepository {
  private spaces;
  private memberships;
  private milestones;
  private tasks;
  private versions;
  private drafts;
  private attempts;
  private invites;
  private jobs;
  private users;
  private sessions;
  private audit;
  private rateBuckets;
  constructor(
    private client: MongoClient,
    db: Db,
    private reviewsEnabled = false,
  ) {
    this.spaces = db.collection<SpaceDocument>('spaces');
    this.memberships = db.collection<MembershipDocument>('memberships');
    this.milestones = db.collection<MilestoneDocument>('milestones');
    this.tasks = db.collection<TaskDocument>('tasks');
    this.versions = db.collection<TaskVersionDocument>('taskVersions');
    this.drafts = db.collection<DraftDocument>('drafts');
    this.attempts = db.collection<AttemptDocument>('attempts');
    this.invites = db.collection<InvitationDocument>('invitations');
    this.jobs = db.collection<ReviewJobDocument>('reviewJobs');
    this.users = db.collection<UserDocument>('users');
    this.sessions = db.collection<SessionDocument>('sessions');
    this.audit = db.collection<AuditDocument>('adminAudit');
    this.rateBuckets = db.collection<{ _id: string; count: number; expiresAt: Date }>(
      'preparationRateLimits',
    );
  }
  async ensureIndexes() {
    await Promise.all([
      this.rateBuckets.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.spaces.createIndex({ ownerId: 1, createdAt: -1 }),
      this.memberships.createIndex({ spaceId: 1, userId: 1 }, { unique: true }),
      this.memberships.createIndex({ userId: 1, state: 1 }),
      this.milestones.createIndex({ spaceId: 1, startDate: 1 }),
      this.tasks.createIndex({ spaceId: 1 }),
      this.versions.createIndex({ taskId: 1, version: 1 }, { unique: true }),
      this.drafts.createIndex({ taskId: 1, userId: 1, version: 1 }, { unique: true }),
      this.drafts.createIndex({ spaceId: 1 }),
      this.attempts.createIndex({ userId: 1, idempotencyKey: 1 }, { unique: true }),
      this.attempts.createIndex({ spaceId: 1, taskId: 1, userId: 1, createdAt: -1 }),
      this.attempts.createIndex({ userId: 1, createdAt: -1 }),
      this.invites.createIndex({ tokenHash: 1 }, { unique: true }),
      this.invites.createIndex({ spaceId: 1 }),
      this.jobs.createIndex({ attemptId: 1 }, { unique: true }),
    ]);
  }
  async limitWrites(userId: string) {
    const bucket = Math.floor(Date.now() / 60_000);
    const key = `${userId}:${bucket}`;
    let value;
    try {
      value = await this.rateBuckets.findOneAndUpdate(
        { _id: key },
        { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((bucket + 2) * 60_000) } },
        { upsert: true, returnDocument: 'after' },
      );
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
      value = await this.rateBuckets.findOneAndUpdate(
        { _id: key },
        { $inc: { count: 1 } },
        { returnDocument: 'after' },
      );
    }
    if (!value || value.count > 120)
      throw new AppError(
        'RATE_LIMITED',
        'Too many preparation changes. Try again in one minute.',
        429,
      );
  }
  private async atomic<T>(work: (session: ClientSession) => Promise<T>) {
    const session = this.client.startSession();
    try {
      return await session.withTransaction(() => work(session));
    } finally {
      await session.endSession();
    }
  }
  private async actor(actor: SpaceActor, session: ClientSession) {
    const login = await this.sessions.findOne(
      { _id: actor.sessionHash, userId: actor.userId, expiresAt: { $gt: new Date() } },
      { session },
    );
    const user = await this.users.findOne({ _id: actor.userId, status: 'active' }, { session });
    if (!login || !user) throw new AppError('SESSION_EXPIRED', 'Please sign in again.', 401);
    return user;
  }
  private async auditAccess(
    actor: SpaceActor,
    user: UserDocument,
    action: string,
    targetId: string | null,
    session: ClientSession,
    details: Record<string, unknown> | null = null,
  ) {
    if (user.role !== 'admin') return;
    await this.audit.insertOne(
      {
        _id: randomToken(),
        actorId: user._id,
        action,
        targetId,
        requestId: actor.requestId,
        createdAt: new Date(),
        reason: null,
        before: null,
        after: details,
      },
      { session },
    );
  }
  private async access(
    actor: SpaceActor,
    id: string,
    session: ClientSession,
    manage = false,
    write = false,
  ) {
    const user = await this.actor(actor, session);
    const space = write
      ? await this.spaces.findOneAndUpdate(
          { _id: id },
          { $inc: { revision: 1 } },
          { session, returnDocument: 'after' },
        )
      : await this.spaces.findOne({ _id: id }, { session });
    if (!space) throw new AppError('NOT_FOUND', 'Space not found.', 404);
    const membership = await this.memberships.findOne(
      { spaceId: id, userId: user._id },
      { session },
    );
    requireSpaceAccess(user, space, membership, manage);
    return { user, space };
  }
  private publicSpace(space: SpaceDocument, user: UserDocument) {
    const { _id, revision, createdAt, ...value } = space;
    return {
      ...value,
      id: _id,
      createdAt: createdAt.toISOString(),
      canManage: canManage(user, space),
    };
  }
  private taskFields(version: TaskVersionDocument): CreateTask {
    return {
      milestoneId: version.milestoneId,
      title: version.title,
      prompt: version.prompt,
      objective: version.objective,
      rubric: version.rubric,
      estimatedMinutes: version.estimatedMinutes,
      scheduledDate: version.scheduledDate,
      ...(version.coding ? { coding: version.coding } : {}),
    };
  }
  private publicTask(task: TaskDocument, version: TaskVersionDocument) {
    return {
      ...this.taskFields(version),
      ...(version.provenance ? { provenance: version.provenance } : {}),
      id: task._id,
      version: task.version,
      archived: task.archived,
    };
  }
  private publicAttempt(attempt: AttemptDocument) {
    return {
      id: attempt._id,
      spaceId: attempt.spaceId,
      spaceTitle: attempt.spaceTitle,
      taskId: attempt.taskId,
      version: attempt.version,
      answer: attempt.answer,
      snapshot: attempt.snapshot,
      createdAt: attempt.createdAt.toISOString(),
      reviewStatus: attempt.reviewStatus,
    };
  }
  private async task(spaceId: string, id: string, session: ClientSession) {
    const task = await this.tasks.findOne({ _id: id, spaceId }, { session });
    if (!task) throw new AppError('NOT_FOUND', 'Task not found.', 404);
    const version = await this.versions.findOne({ taskId: id, version: task.version }, { session });
    if (!version) throw new Error('Task version missing');
    return { task, version };
  }
  async create(actor: SpaceActor, input: CreateSpace) {
    return this.atomic(async (session) => {
      const user = await this.actor(actor, session);
      // Serialize a user's space creation so the quota also holds under concurrent requests.
      await this.users.updateOne(
        { _id: user._id },
        { $inc: { preparationRevision: 1 } },
        { session },
      );
      if ((await this.spaces.countDocuments({ ownerId: user._id }, { session })) >= 100)
        throw new AppError('SPACE_LIMIT', 'You can create up to 100 spaces.', 409);
      const space: SpaceDocument = {
        ...input,
        _id: randomToken(),
        ownerId: user._id,
        archived: false,
        createdAt: new Date(),
        revision: 0,
      };
      await this.spaces.insertOne(space, { session });
      await this.memberships.insertOne(
        {
          _id: randomToken(),
          spaceId: space._id,
          userId: user._id,
          state: 'active',
          joinedAt: new Date(),
        },
        { session },
      );
      await this.auditAccess(actor, user, 'space.create', space._id, session);
      return this.publicSpace(space, user);
    });
  }
  async list(actor: SpaceActor, page: number, limit: number, all: boolean) {
    return this.atomic(async (session) => {
      const user = await this.actor(actor, session);
      if (all && user.role !== 'admin')
        throw new AppError('FORBIDDEN', 'Administrator access is required.', 403);
      const memberships = all
        ? []
        : await this.memberships.find({ userId: user._id, state: 'active' }, { session }).toArray();
      const rows = await this.spaces
        .find(
          all
            ? {}
            : { $or: [{ ownerId: user._id }, { _id: { $in: memberships.map((m) => m.spaceId) } }] },
          { session },
        )
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit + 1)
        .toArray();
      await this.auditAccess(actor, user, 'spaces.list', null, session, {
        scope: all ? 'all' : 'mine',
      });
      return {
        spaces: rows.slice(0, limit).map((space) => this.publicSpace(space, user)),
        page,
        hasMore: rows.length > limit,
      };
    });
  }
  async detail(actor: SpaceActor, id: string) {
    return this.atomic(async (session) => {
      const { user, space } = await this.access(actor, id, session);
      const milestones = await this.milestones
        .find({ spaceId: id }, { session })
        .sort({ startDate: 1, _id: 1 })
        .limit(100)
        .toArray();
      const tasks = await this.tasks
        .find({ spaceId: id }, { session })
        .sort({ createdAt: 1, _id: 1 })
        .limit(500)
        .toArray();
      const versions = tasks.length
        ? await this.versions
            .find(
              {
                spaceId: id,
                $or: tasks.map((task) => ({ taskId: task._id, version: task.version })),
              },
              { session },
            )
            .toArray()
        : [];
      const memberships = await this.memberships
        .find({ spaceId: id, state: 'active' }, { session })
        .toArray();
      const users = await this.users
        .find(
          { _id: { $in: memberships.map((m) => m.userId) } },
          { session, projection: { name: 1, status: 1 } },
        )
        .toArray();
      await this.auditAccess(actor, user, 'space.read', id, session);
      return {
        space: this.publicSpace(space, user),
        milestones: milestones.map(({ _id, spaceId, ...milestone }) => ({ ...milestone, id: _id })),
        tasks: tasks.map((task) => {
          const version = versions.find((v) => v.taskId === task._id && v.version === task.version);
          if (!version) throw new Error('Task version missing');
          return this.publicTask(task, version);
        }),
        members: memberships.map((m) => ({
          id: m.userId,
          name: users.find((u) => u._id === m.userId)?.name ?? 'Unavailable user',
          owner: m.userId === space.ownerId,
        })),
      };
    });
  }
  async archiveSpace(actor: SpaceActor, id: string, archived: boolean) {
    return this.atomic(async (session) => {
      const { user } = await this.access(actor, id, session, true, true);
      await this.spaces.updateOne({ _id: id }, { $set: { archived } }, { session });
      await this.auditAccess(actor, user, 'space.archive', id, session, { archived });
    });
  }
  async addMilestone(actor: SpaceActor, id: string, input: CreateMilestone) {
    return this.atomic(async (session) => {
      const { user, space } = await this.access(actor, id, session, true, true);
      requireWritable(space);
      if (input.endDate > space.targetDate)
        throw new AppError('INVALID_SCHEDULE', 'Milestone must end by the space target date.', 400);
      if ((await this.milestones.countDocuments({ spaceId: id }, { session })) >= 100)
        throw new AppError('MILESTONE_LIMIT', 'This space already has 100 milestones.', 409);
      const milestone = { ...input, _id: randomToken(), spaceId: id };
      await this.milestones.insertOne(milestone, { session });
      await this.auditAccess(actor, user, 'milestone.create', id, session, {
        milestoneId: milestone._id,
      });
      return { ...input, id: milestone._id };
    });
  }
  private async checkSchedule(spaceId: string, input: CreateTask, session: ClientSession) {
    const milestone = await this.milestones.findOne(
      { _id: input.milestoneId, spaceId },
      { session },
    );
    if (!milestone) throw new AppError('NOT_FOUND', 'Milestone not found in this space.', 404);
    if (input.scheduledDate < milestone.startDate || input.scheduledDate > milestone.endDate)
      throw new AppError('INVALID_SCHEDULE', 'Task date must be inside its milestone week.', 400);
  }
  async saveTask(actor: SpaceActor, id: string, input: CreateTask | EditTask, taskId?: string) {
    return this.atomic(async (session) => {
      const { user, space } = await this.access(actor, id, session, true, true);
      requireWritable(space);
      await this.checkSchedule(id, input, session);
      let task: TaskDocument;
      if (taskId) {
        task = (await this.task(id, taskId, session)).task;
        if (!('expectedVersion' in input) || task.version !== input.expectedVersion)
          throw new AppError('VERSION_CONFLICT', 'This task changed. Reload before editing.', 409);
        if (task.archived)
          throw new AppError('TASK_ARCHIVED', 'Restore this task before editing.', 409);
        task = { ...task, version: task.version + 1 };
        await this.tasks.updateOne(
          { _id: taskId },
          { $set: { version: task.version } },
          { session },
        );
      } else {
        if ((await this.tasks.countDocuments({ spaceId: id }, { session })) >= 500)
          throw new AppError('TASK_LIMIT', 'This space already has 500 tasks.', 409);
        task = {
          _id: randomToken(),
          spaceId: id,
          version: 1,
          archived: false,
          createdAt: new Date(),
        };
        await this.tasks.insertOne(task, { session });
      }
      const { expectedVersion, ...fields } = input as EditTask;
      const version: TaskVersionDocument = {
        ...fields,
        _id: randomToken(),
        taskId: task._id,
        spaceId: id,
        version: task.version,
        createdAt: new Date(),
        actorId: user._id,
      };
      await this.versions.insertOne(version, { session });
      await this.auditAccess(actor, user, taskId ? 'task.edit' : 'task.create', id, session, {
        taskId: task._id,
        version: task.version,
      });
      return this.publicTask(task, version);
    });
  }
  async archiveTask(
    actor: SpaceActor,
    id: string,
    taskId: string,
    archived: boolean,
    expectedVersion: number,
  ) {
    return this.atomic(async (session) => {
      const { user, space } = await this.access(actor, id, session, true, true);
      requireWritable(space);
      const { task } = await this.task(id, taskId, session);
      if (task.version !== expectedVersion)
        throw new AppError('VERSION_CONFLICT', 'Reload the task before changing it.', 409);
      await this.tasks.updateOne({ _id: taskId }, { $set: { archived } }, { session });
      await this.auditAccess(actor, user, 'task.archive', id, session, { taskId, archived });
    });
  }
  async taskDetail(actor: SpaceActor, id: string, taskId: string, memberId?: string, page = 1) {
    return this.atomic(async (session) => {
      const { user } = await this.access(actor, id, session);
      const target = memberId ?? user._id;
      if (target !== user._id && user.role !== 'admin')
        throw new AppError(
          'FORBIDDEN',
          'Answers and drafts are private to their author and platform admins.',
          403,
        );
      const { task, version } = await this.task(id, taskId, session);
      const draft = await this.drafts.findOne(
        { taskId, userId: target, version: task.version },
        { session },
      );
      const attempts = await this.attempts
        .find({ spaceId: id, taskId, userId: target }, { session })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * 20)
        .limit(21)
        .toArray();
      await this.auditAccess(actor, user, 'task.answers.read', id, session, {
        taskId,
        memberId: target,
      });
      return {
        task: this.publicTask(task, version),
        draft: { answer: draft?.answer ?? '', revision: draft?.revision ?? 0 },
        attempts: attempts.slice(0, 20).map((a) => this.publicAttempt(a)),
        hasMore: attempts.length > 20,
        memberId: target,
      };
    });
  }
  async saveDraft(actor: SpaceActor, id: string, taskId: string, input: SaveDraft) {
    try {
      return await this.atomic(async (session) => {
        const { user, space } = await this.access(actor, id, session, false, true);
        requireWritable(space);
        const { task } = await this.task(id, taskId, session);
        if (task.archived) throw new AppError('TASK_ARCHIVED', 'This task is archived.', 409);
        if (task.version !== input.version)
          throw new AppError(
            'VERSION_CONFLICT',
            'The question changed. Copy your answer, then reload.',
            409,
          );
        const key = `${taskId}:${user._id}:${input.version}`;
        if (input.revision === 0)
          await this.drafts.insertOne(
            {
              _id: key,
              spaceId: id,
              taskId,
              userId: user._id,
              version: input.version,
              answer: input.answer,
              revision: 1,
              updatedAt: new Date(),
            },
            { session },
          );
        else {
          const result = await this.drafts.updateOne(
            { _id: key, revision: input.revision },
            { $set: { answer: input.answer, updatedAt: new Date() }, $inc: { revision: 1 } },
            { session },
          );
          if (!result.matchedCount)
            throw new AppError(
              'DRAFT_CONFLICT',
              'A newer draft exists. Copy your text before reloading.',
              409,
            );
        }
        await this.auditAccess(actor, user, 'draft.save', id, session, { taskId });
        return { answer: input.answer, revision: input.revision + 1 };
      });
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000)
        throw new AppError(
          'DRAFT_CONFLICT',
          'A newer draft exists. Copy your text before reloading.',
          409,
        );
      throw error;
    }
  }
  async submit(actor: SpaceActor, id: string, taskId: string, input: SubmitAnswer) {
    try {
      return await this.atomic(async (session) => {
        const { user, space } = await this.access(actor, id, session, false, true);
        const payloadHash = hashToken(
          JSON.stringify({ spaceId: id, taskId, version: input.version, answer: input.answer }),
        );
        const existing = await this.attempts.findOne(
          { userId: user._id, idempotencyKey: input.idempotencyKey },
          { session },
        );
        if (existing) {
          if (existing.payloadHash !== payloadHash)
            throw new AppError(
              'IDEMPOTENCY_CONFLICT',
              'This submission key was already used for a different answer.',
              409,
            );
          return this.publicAttempt(existing);
        }
        requireWritable(space);
        const { task, version } = await this.task(id, taskId, session);
        if (task.archived) throw new AppError('TASK_ARCHIVED', 'This task is archived.', 409);
        if (task.version !== input.version)
          throw new AppError(
            'VERSION_CONFLICT',
            'The question changed. Copy your answer, then reload.',
            409,
          );
        const attempt: AttemptDocument = {
          _id: randomToken(),
          spaceId: id,
          spaceTitle: space.title,
          taskId,
          userId: user._id,
          version: task.version,
          answer: input.answer,
          snapshot: this.taskFields(version),
          idempotencyKey: input.idempotencyKey,
          payloadHash,
          createdAt: new Date(),
          reviewStatus: this.reviewsEnabled ? 'queued' : 'unavailable',
        };
        await this.attempts.insertOne(attempt, { session });
        await this.jobs.insertOne(
          {
            _id: randomToken(),
            attemptId: attempt._id,
            userId: user._id,
            status: this.reviewsEnabled ? 'queued' : 'unavailable',
            reason: this.reviewsEnabled ? null : 'provider_not_configured',
            runs: 0,
            nextRunAt: new Date(),
            createdAt: new Date(),
          },
          { session },
        );
        await this.drafts.deleteOne(
          { taskId, userId: user._id, version: task.version, answer: input.answer },
          { session },
        );
        await this.auditAccess(actor, user, 'attempt.submit', id, session, {
          taskId,
          attemptId: attempt._id,
        });
        return this.publicAttempt(attempt);
      });
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000)
        throw new AppError(
          'IDEMPOTENCY_CONFLICT',
          'This submission key was used concurrently. Retry with the same answer.',
          409,
        );
      throw error;
    }
  }
  async progress(actor: SpaceActor, id: string) {
    return this.atomic(async (session) => {
      const { user } = await this.access(actor, id, session);
      const tasks = await this.tasks.find({ spaceId: id, archived: false }, { session }).toArray();
      const members = await this.memberships
        .find({ spaceId: id, state: 'active' }, { session })
        .toArray();
      const users = await this.users
        .find({ _id: { $in: members.map((m) => m.userId) } }, { session, projection: { name: 1 } })
        .toArray();
      const submitted = await this.attempts
        .aggregate<{ _id: { userId: string; taskId: string } }>(
          [
            { $match: { spaceId: id } },
            { $group: { _id: { userId: '$userId', taskId: '$taskId' } } },
          ],
          { session },
        )
        .toArray();
      const drafts = await this.drafts
        .find({ spaceId: id }, { session, projection: { userId: 1, taskId: 1, version: 1 } })
        .toArray();
      await this.auditAccess(actor, user, 'space.progress.read', id, session);
      return {
        totalTasks: tasks.length,
        members: members.map((member) => {
          const statuses = tasks.map((task) => ({
            taskId: task._id,
            status: submitted.some(
              (s) => s._id.userId === member.userId && s._id.taskId === task._id,
            )
              ? ('submitted' as const)
              : drafts.some(
                    (d) =>
                      d.userId === member.userId &&
                      d.taskId === task._id &&
                      d.version === task.version,
                  )
                ? ('draft' as const)
                : ('not_started' as const),
          }));
          return {
            id: member.userId,
            name: users.find((u) => u._id === member.userId)?.name ?? 'Unavailable user',
            submitted: statuses.filter((s) => s.status === 'submitted').length,
            drafts: statuses.filter((s) => s.status === 'draft').length,
            statuses,
          };
        }),
      };
    });
  }
  async createInvite(actor: SpaceActor, id: string) {
    return this.atomic(async (session) => {
      const { user, space } = await this.access(actor, id, session, true, true);
      requireWritable(space);
      if (space.mode !== 'shared')
        throw new AppError(
          'PERSONAL_SPACE',
          'Invitations are available only in shared spaces.',
          409,
        );
      if (
        (await this.invites.countDocuments(
          { spaceId: id, revoked: false, expiresAt: { $gt: new Date() } },
          { session },
        )) >= 10
      )
        throw new AppError(
          'INVITE_LIMIT',
          'Revoke an active invitation before creating another.',
          409,
        );
      const code = randomToken();
      const invitation: InvitationDocument = {
        _id: randomToken(),
        spaceId: id,
        tokenHash: hashToken(code),
        createdAt: new Date(),
        expiresAt: new Date(Date.now() + 7 * 86400000),
        revoked: false,
      };
      await this.invites.insertOne(invitation, { session });
      await this.auditAccess(actor, user, 'invitation.create', id, session);
      return {
        id: invitation._id,
        code,
        createdAt: invitation.createdAt.toISOString(),
        expiresAt: invitation.expiresAt.toISOString(),
        revoked: false,
      };
    });
  }
  async invitations(actor: SpaceActor, id: string) {
    return this.atomic(async (session) => {
      const { user } = await this.access(actor, id, session, true);
      const invitations = await this.invites
        .find({ spaceId: id }, { session })
        .sort({ createdAt: -1 })
        .limit(50)
        .toArray();
      await this.auditAccess(actor, user, 'invitations.read', id, session);
      return {
        invitations: invitations.map((i) => ({
          id: i._id,
          createdAt: i.createdAt.toISOString(),
          expiresAt: i.expiresAt.toISOString(),
          revoked: i.revoked,
        })),
      };
    });
  }
  async revokeInvite(actor: SpaceActor, id: string, inviteId: string) {
    return this.atomic(async (session) => {
      const { user } = await this.access(actor, id, session, true, true);
      const result = await this.invites.updateOne(
        { _id: inviteId, spaceId: id },
        { $set: { revoked: true } },
        { session },
      );
      if (!result.matchedCount) throw new AppError('NOT_FOUND', 'Invitation not found.', 404);
      await this.auditAccess(actor, user, 'invitation.revoke', id, session, { inviteId });
    });
  }
  private async invitation(code: string, session: ClientSession) {
    const invite = await this.invites.findOne(
      { tokenHash: hashToken(code), revoked: false, expiresAt: { $gt: new Date() } },
      { session },
    );
    if (!invite)
      throw new AppError('INVITE_UNAVAILABLE', 'This invitation has expired or been revoked.', 404);
    return invite;
  }
  async preview(actor: SpaceActor, code: string) {
    return this.atomic(async (session) => {
      const user = await this.actor(actor, session);
      const invite = await this.invitation(code, session);
      const space = await this.spaces.findOne(
        { _id: invite.spaceId, archived: false, mode: 'shared' },
        { session },
      );
      if (!space) throw new AppError('INVITE_UNAVAILABLE', 'This invitation is unavailable.', 404);
      const owner = await this.users.findOne({ _id: space.ownerId }, { session });
      await this.auditAccess(actor, user, 'invitation.preview', space._id, session);
      return {
        title: space.title,
        goal: space.goal,
        creator: owner?.name ?? 'Space creator',
        expiresAt: invite.expiresAt.toISOString(),
      };
    });
  }
  async join(actor: SpaceActor, code: string) {
    return this.atomic(async (session) => {
      const user = await this.actor(actor, session);
      const invite = await this.invitation(code, session);
      const space = await this.spaces.findOneAndUpdate(
        { _id: invite.spaceId, mode: 'shared', archived: false },
        { $inc: { revision: 1 } },
        { session, returnDocument: 'after' },
      );
      if (!space) throw new AppError('INVITE_UNAVAILABLE', 'This invitation is unavailable.', 404);
      const membership = await this.memberships.findOne(
        { spaceId: space._id, userId: user._id },
        { session },
      );
      if (
        membership?.state === 'removed' &&
        membership.removedAt &&
        invite.createdAt <= membership.removedAt
      )
        throw new AppError(
          'NEW_INVITE_REQUIRED',
          'Ask the creator for a new invitation after removal.',
          403,
        );
      if (membership?.state !== 'active') {
        if (
          (await this.memberships.countDocuments(
            { spaceId: space._id, state: 'active' },
            { session },
          )) >= 100
        )
          throw new AppError('MEMBER_LIMIT', 'This space has reached its 100-member limit.', 409);
        await this.memberships.updateOne(
          { spaceId: space._id, userId: user._id },
          { $set: { state: 'active', joinedAt: new Date() }, $setOnInsert: { _id: randomToken() } },
          { session, upsert: true },
        );
      }
      await this.auditAccess(actor, user, 'space.join', space._id, session);
      return { spaceId: space._id };
    });
  }
  async removeMember(actor: SpaceActor, id: string, target: string, leave = false) {
    return this.atomic(async (session) => {
      const { user, space } = await this.access(actor, id, session, !leave, true);
      if (target === space.ownerId)
        throw new AppError(
          'OWNER_REQUIRED',
          'The creator must keep ownership. Archive the space instead.',
          409,
        );
      if (leave && target !== user._id)
        throw new AppError('FORBIDDEN', 'You can only leave for yourself.', 403);
      const result = await this.memberships.updateOne(
        { spaceId: id, userId: target, state: 'active' },
        { $set: { state: leave ? 'left' : 'removed', removedAt: new Date() } },
        { session },
      );
      if (!result.matchedCount) throw new AppError('NOT_FOUND', 'Active member not found.', 404);
      await this.auditAccess(actor, user, leave ? 'space.leave' : 'member.remove', id, session, {
        memberId: target,
      });
    });
  }
  async history(actor: SpaceActor, page: number, limit: number) {
    return this.atomic(async (session) => {
      const user = await this.actor(actor, session);
      const rows = await this.attempts
        .find({ userId: user._id }, { session })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit + 1)
        .toArray();
      await this.auditAccess(actor, user, 'attempts.history', null, session);
      return {
        attempts: rows.slice(0, limit).map((a) => this.publicAttempt(a)),
        page,
        hasMore: rows.length > limit,
      };
    });
  }
}
