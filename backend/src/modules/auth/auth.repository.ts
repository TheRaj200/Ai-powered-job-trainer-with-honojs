import { MongoServerError, type MongoClient, type Db } from 'mongodb';
import type { Provider } from '@interview-trainer/contracts';
import type {
  IdentityDocument,
  OAuthTransaction,
  ProviderIdentity,
  RateBucket,
  SessionDocument,
  UserDocument,
} from './auth.model.js';
import { AppError } from '../../lib/errors.js';
import { randomToken } from '../../lib/crypto.js';

export class AuthRepository {
  readonly users;
  readonly identities;
  readonly sessions;
  readonly transactions;
  readonly rateBuckets;
  constructor(
    private readonly client: MongoClient,
    db: Db,
  ) {
    this.users = db.collection<UserDocument>('users');
    this.identities = db.collection<IdentityDocument>('authIdentities');
    this.sessions = db.collection<SessionDocument>('sessions');
    this.transactions = db.collection<OAuthTransaction>('oauthTransactions');
    this.rateBuckets = db.collection<RateBucket>('authRateLimits');
  }
  async ensureIndexes() {
    await Promise.all([
      this.identities.createIndex({ provider: 1, providerId: 1 }, { unique: true }),
      this.identities.createIndex({ userId: 1, provider: 1 }, { unique: true }),
      this.sessions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.sessions.createIndex({ userId: 1 }),
      this.transactions.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
      this.rateBuckets.createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    ]);
  }
  findUser(id: string) {
    return this.users.findOne({ _id: id });
  }
  async providers(userId: string): Promise<Provider[]> {
    return (await this.identities.find({ userId }, { projection: { provider: 1 } }).toArray()).map(
      (i) => i.provider,
    );
  }
  async resolveIdentity(
    identity: ProviderIdentity,
    linkUserId: string | null,
    linkSessionHash?: string,
  ): Promise<string> {
    // The transaction prevents orphan users and partially linked accounts. Atlas supports transactions.
    const session = this.client.startSession();
    try {
      return await session.withTransaction(async () => {
        if (linkUserId) {
          const activeSession =
            linkSessionHash &&
            (await this.sessions.findOne(
              { _id: linkSessionHash, userId: linkUserId, expiresAt: { $gt: new Date() } },
              { session },
            ));
          if (!activeSession)
            throw new AppError(
              'SESSION_EXPIRED',
              'Sign in again before linking this account.',
              401,
            );
        }
        const existing = await this.identities.findOne(
          { provider: identity.provider, providerId: identity.providerId },
          { session },
        );
        if (existing) {
          if (linkUserId && existing.userId !== linkUserId)
            throw new AppError(
              'ACCOUNT_ALREADY_LINKED',
              'This provider account belongs to another account.',
              409,
            );
          return existing.userId;
        }
        if (linkUserId) {
          const owner = await this.users.findOne(
            { _id: linkUserId, status: 'active' },
            { session },
          );
          if (!owner) throw new AppError('SESSION_EXPIRED', 'Please sign in again.', 401);
          const other = await this.identities.findOne(
            { userId: linkUserId, provider: identity.provider },
            { session },
          );
          if (other)
            throw new AppError(
              'PROVIDER_ALREADY_LINKED',
              'A different account from this provider is already linked.',
              409,
            );
        }
        const userId = linkUserId ?? randomToken();
        if (!linkUserId) {
          await this.users.insertOne(
            {
              _id: userId,
              name: identity.name,
              avatarUrl: identity.avatarUrl,
              onboardingCompleted: false,
              status: 'active',
              role: 'user',
              createdAt: new Date(),
            },
            { session },
          );
        }
        await this.identities.insertOne(
          { ...identity, _id: randomToken(), userId, createdAt: new Date() },
          { session },
        );
        return userId;
      });
    } catch (error) {
      if (error instanceof MongoServerError && error.code === 11000) {
        const existing = await this.identities.findOne({
          provider: identity.provider,
          providerId: identity.providerId,
        });
        if (existing && (!linkUserId || existing.userId === linkUserId)) return existing.userId;
        throw new AppError(
          'ACCOUNT_ALREADY_LINKED',
          'This provider is already linked. Sign in again to continue.',
          409,
        );
      }
      throw error;
    } finally {
      await session.endSession();
    }
  }
  async consumeTransaction(id: string, bindingHash: string, provider: Provider) {
    return this.transactions.findOneAndDelete({
      _id: id,
      bindingHash,
      provider,
      expiresAt: { $gt: new Date() },
    });
  }
  findSession(hash: string) {
    return this.sessions.findOne({ _id: hash, expiresAt: { $gt: new Date() } });
  }
  createTransaction(transaction: OAuthTransaction) {
    return this.transactions.insertOne(transaction);
  }
  revokeSession(hash: string) {
    return this.sessions.deleteOne({ _id: hash });
  }
  completeOnboarding(userId: string, name: string) {
    return this.users.updateOne(
      { _id: userId, status: 'active' },
      { $set: { name, onboardingCompleted: true } },
    );
  }
  async createSession(sessionDocument: SessionDocument, oldHash?: string) {
    const transaction = this.client.startSession();
    try {
      await transaction.withTransaction(async () => {
        const result = await this.users.updateOne(
          { _id: sessionDocument.userId, status: 'active' },
          { $set: { lastLoginAt: sessionDocument.createdAt } },
          { session: transaction },
        );
        if (!result.matchedCount)
          throw new AppError('ACCOUNT_DISABLED', 'This account is unavailable.', 403);
        await this.sessions.insertOne(sessionDocument, { session: transaction });
        if (oldHash) await this.sessions.deleteOne({ _id: oldHash }, { session: transaction });
      });
    } finally {
      await transaction.endSession();
    }
  }
  async rateLimit(key: string, limit: number, windowMs: number) {
    const bucket = Math.floor(Date.now() / windowMs);
    const id = `${key}:${bucket}`;
    let value;
    try {
      value = await this.rateBuckets.findOneAndUpdate(
        { _id: id },
        {
          $inc: { count: 1 },
          $setOnInsert: { expiresAt: new Date((bucket + 2) * windowMs) },
        },
        { upsert: true, returnDocument: 'after' },
      );
    } catch (error) {
      if (!(error instanceof MongoServerError && error.code === 11000)) throw error;
      value = await this.rateBuckets.findOneAndUpdate(
        { _id: id },
        { $inc: { count: 1 } },
        { returnDocument: 'after' },
      );
    }
    if (!value || value.count > limit)
      throw new AppError('RATE_LIMITED', 'Too many attempts. Please try again shortly.', 429);
  }
}
