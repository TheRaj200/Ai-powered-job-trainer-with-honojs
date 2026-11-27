import { type MongoClient, type Db, type ClientSession, MongoServerError } from 'mongodb';
import type { AdminUpdate, AdminUser } from '@interview-trainer/contracts';
import type {
  UserDocument,
  IdentityDocument,
  SessionDocument,
  OAuthTransaction,
} from '../auth/auth.model.js';
import type { AdminActor, AuditDocument, PolicyLock } from './admin.model.js';
import { randomToken } from '../../lib/crypto.js';
import { AppError } from '../../lib/errors.js';

export class AdminRepository {
  private readonly users;
  private readonly identities;
  private readonly sessions;
  private readonly oauthTransactions;
  private readonly audit;
  private readonly policy;
  constructor(
    private readonly client: MongoClient,
    db: Db,
  ) {
    this.users = db.collection<UserDocument>('users');
    this.identities = db.collection<IdentityDocument>('authIdentities');
    this.sessions = db.collection<SessionDocument>('sessions');
    this.oauthTransactions = db.collection<OAuthTransaction>('oauthTransactions');
    this.audit = db.collection<AuditDocument>('adminAudit');
    this.policy = db.collection<PolicyLock>('adminPolicy');
  }
  async ensureIndexes() {
    await Promise.all([
      this.users.createIndex({ role: 1, status: 1 }),
      this.users.createIndex({ createdAt: -1, _id: -1 }),
      this.audit.createIndex({ createdAt: -1, _id: -1 }),
      this.audit.createIndex({ targetId: 1, createdAt: -1 }),
    ]);
    try {
      await this.policy.updateOne(
        { _id: 'roles' },
        { $setOnInsert: { version: 0 } },
        { upsert: true },
      );
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
    }
  }
  private async atomic<T>(work: (session: ClientSession) => Promise<T>) {
    const session = this.client.startSession();
    try {
      return await session.withTransaction(() => work(session));
    } finally {
      await session.endSession();
    }
  }
  private async authorize(actor: AdminActor, session: ClientSession) {
    const user = await this.users.findOne(
      { _id: actor.userId, role: 'admin', status: 'active' },
      { session },
    );
    const login = await this.sessions.findOne(
      { _id: actor.sessionHash, userId: actor.userId, expiresAt: { $gt: new Date() } },
      { session },
    );
    if (!login) throw new AppError('SESSION_EXPIRED', 'Please sign in again.', 401);
    if (!user) throw new AppError('FORBIDDEN', 'Administrator access is required.', 403);
  }
  private async record(
    actor: AdminActor,
    action: string,
    targetId: string | null,
    session: ClientSession,
    reason: string | null = null,
    before: Record<string, unknown> | null = null,
    after: Record<string, unknown> | null = null,
  ) {
    await this.audit.insertOne(
      {
        _id: randomToken(),
        actorId: actor.userId,
        action,
        targetId,
        requestId: actor.requestId,
        createdAt: new Date(),
        reason,
        before,
        after,
      },
      { session },
    );
  }
  private serialize(
    user: UserDocument,
    providers: Pick<IdentityDocument, 'provider'>[],
  ): AdminUser {
    return {
      id: user._id,
      name: user.name,
      avatarUrl: user.avatarUrl,
      onboardingCompleted: user.onboardingCompleted,
      role: user.role ?? 'user',
      status: user.status,
      providers: providers.map((i) => i.provider),
      createdAt: user.createdAt.toISOString(),
      lastLoginAt: user.lastLoginAt?.toISOString() ?? null,
    };
  }
  async list(actor: AdminActor, page: number, limit: number) {
    return this.atomic(async (session) => {
      await this.authorize(actor, session);
      const rows = await this.users
        .find({}, { session })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit + 1)
        .toArray();
      const visibleRows = rows.slice(0, limit);
      const identities = await this.identities
        .find(
          { userId: { $in: visibleRows.map((row) => row._id) } },
          { session, projection: { userId: 1, provider: 1 } },
        )
        .toArray();
      const users = visibleRows.map((row) =>
        this.serialize(
          row,
          identities.filter((identity) => identity.userId === row._id),
        ),
      );
      await this.record(actor, 'users.list', null, session);
      return { users, page, hasMore: rows.length > limit };
    });
  }
  async detail(actor: AdminActor, id: string) {
    return this.atomic(async (session) => {
      await this.authorize(actor, session);
      const user = await this.users.findOne({ _id: id }, { session });
      if (!user) throw new AppError('NOT_FOUND', 'User not found.', 404);
      const identities = await this.identities.find({ userId: id }, { session }).toArray();
      const activeSessions = await this.sessions.countDocuments(
        { userId: id, expiresAt: { $gt: new Date() } },
        { session },
      );
      await this.record(actor, 'user.read', id, session);
      return {
        user: this.serialize(user, identities),
        activeSessions,
        identities: identities.map((i) => ({
          provider: i.provider,
          email: i.email,
          emailVerified: i.emailVerified,
        })),
      };
    });
  }
  async change(
    actor: AdminActor,
    id: string,
    action: 'update' | 'delete' | 'revoke',
    reason: string,
    patch: Omit<AdminUpdate, 'reason'> = {},
  ) {
    return this.atomic(async (session) => {
      // Every role/status mutation locks the same document. This avoids write skew when
      // two admins concurrently disable/demote each other or bootstrap the first admin.
      await this.policy.updateOne({ _id: 'roles' }, { $inc: { version: 1 } }, { session });
      await this.authorize(actor, session);
      const user = await this.users.findOne({ _id: id }, { session });
      if (!user) throw new AppError('NOT_FOUND', 'User not found.', 404);
      if (user.status === 'deleted')
        throw new AppError(
          'ACCOUNT_DELETED',
          'Deleted accounts cannot be modified or restored.',
          409,
        );
      const next =
        action === 'delete'
          ? {
              role: 'user' as const,
              status: 'deleted' as const,
              name: 'Deleted user',
              avatarUrl: null,
            }
          : {
              role: patch.role ?? user.role ?? 'user',
              status: patch.status ?? user.status,
              name: patch.name ?? user.name,
            };
      if (
        action !== 'revoke' &&
        user.role === 'admin' &&
        user.status === 'active' &&
        (next.role !== 'admin' || next.status !== 'active')
      ) {
        const others = await this.users.countDocuments(
          { _id: { $ne: id }, role: 'admin', status: 'active' },
          { session },
        );
        if (!others)
          throw new AppError('LAST_ADMIN', 'At least one active administrator must remain.', 409);
      }
      if (action !== 'revoke') await this.users.updateOne({ _id: id }, { $set: next }, { session });
      if (action === 'delete') {
        // Retain provider IDs as tombstones to prevent a deleted account being recreated on login.
        await this.identities.updateMany(
          { userId: id },
          { $set: { name: 'Deleted user', email: null, emailVerified: false, avatarUrl: null } },
          { session },
        );
      }
      if (action !== 'update' || next.status !== 'active' || next.role !== (user.role ?? 'user')) {
        await this.sessions.deleteMany({ userId: id }, { session });
        await this.oauthTransactions.deleteMany({ userId: id }, { session });
      }
      await this.record(
        actor,
        `user.${action}`,
        id,
        session,
        reason,
        { role: user.role ?? 'user', status: user.status, name: user.name },
        action === 'revoke' ? { sessionsRevoked: true } : next,
      );
    });
  }
  async history(actor: AdminActor, page: number, limit: number) {
    return this.atomic(async (session) => {
      await this.authorize(actor, session);
      const rows = await this.audit
        .find({}, { session })
        .sort({ createdAt: -1, _id: -1 })
        .skip((page - 1) * limit)
        .limit(limit + 1)
        .toArray();
      await this.record(actor, 'audit.read', null, session);
      return {
        entries: rows.slice(0, limit).map(({ _id, createdAt, ...row }) => ({
          ...row,
          id: _id,
          createdAt: createdAt.toISOString(),
        })),
        page,
        hasMore: rows.length > limit,
      };
    });
  }
  async bootstrap(userId: string) {
    return this.atomic(async (session) => {
      await this.policy.updateOne({ _id: 'roles' }, { $inc: { version: 1 } }, { session });
      if (await this.users.countDocuments({ role: 'admin', status: 'active' }, { session }))
        throw new AppError(
          'ADMIN_EXISTS',
          'An active administrator already exists. Use the admin dashboard.',
          409,
        );
      const target = await this.users.findOne({ _id: userId, status: 'active' }, { session });
      if (!target) throw new AppError('NOT_FOUND', 'An existing active user ID is required.', 404);
      await this.users.updateOne({ _id: userId }, { $set: { role: 'admin' } }, { session });
      await this.sessions.deleteMany({ userId }, { session });
      await this.record(
        { userId: 'bootstrap-cli', sessionHash: '', requestId: randomToken() },
        'admin.bootstrap',
        userId,
        session,
        'Initial administrator assigned by the deployment operator',
        { role: target.role ?? 'user' },
        { role: 'admin' },
      );
    });
  }
}
