import type { AuthUser, Provider } from '@interview-trainer/contracts';
import { AppError } from '../../lib/errors.js';
import { hashToken, randomToken, validToken } from '../../lib/crypto.js';
import type { AuthRepository } from './auth.repository.js';
import type { ProviderIdentity, SessionDocument, UserDocument } from './auth.model.js';

export const SESSION_SECONDS = 3 * 24 * 60 * 60;
export const OAUTH_SECONDS = 10 * 60;
export type AuthContext = { session: SessionDocument; user: UserDocument };
export function safeReturnTo(input: string, origin: string) {
  // Only product destinations; no arbitrary external redirect or auth callback loop.
  let destination: URL;
  try {
    destination = new URL(input, origin);
  } catch {
    throw new AppError('INVALID_RETURN_URL', 'Invalid return destination.', 400);
  }
  if (
    destination.origin !== origin ||
    !(
      ['/dashboard', '/account', '/join', '/admin', '/history'].includes(destination.pathname) ||
      /^\/spaces\/[A-Za-z0-9_-]{43}(\/tasks\/[A-Za-z0-9_-]{43})?$/.test(destination.pathname)
    )
  ) {
    throw new AppError('INVALID_RETURN_URL', 'Invalid return destination.', 400);
  }
  return `${destination.pathname}${destination.search}`;
}
export class AuthService {
  constructor(
    private readonly repository: AuthRepository,
    readonly origin: string,
  ) {}
  async authenticate(token: string | undefined): Promise<AuthContext | null> {
    if (!validToken(token)) return null;
    const session = await this.repository.findSession(hashToken(token));
    if (!session) return null;
    const user = await this.repository.findUser(session.userId);
    return user?.status === 'active' ? { session, user } : null;
  }
  async publicUser(user: UserDocument): Promise<AuthUser> {
    return {
      id: user._id,
      name: user.name,
      avatarUrl: user.avatarUrl,
      onboardingCompleted: user.onboardingCompleted,
      providers: await this.repository.providers(user._id),
      role: user.role ?? 'user',
    };
  }
  async begin(provider: Provider, returnTo: string, auth: AuthContext | null, linking: boolean) {
    if (linking && !auth)
      throw new AppError('SESSION_EXPIRED', 'Please sign in before linking an account.', 401);
    await this.repository.rateLimit('oauth-start-global', 120, 60_000);
    if (auth) await this.repository.rateLimit(`oauth-start:${auth.user._id}`, 10, 60_000);
    const state = randomToken();
    const binding = randomToken();
    await this.repository.createTransaction({
      _id: hashToken(state),
      bindingHash: hashToken(binding),
      provider,
      intent: linking ? 'link' : 'login',
      userId: linking ? auth!.user._id : null,
      sessionHash: linking ? auth!.session._id : null,
      returnTo: safeReturnTo(returnTo, this.origin),
      expiresAt: new Date(Date.now() + OAUTH_SECONDS * 1000),
    });
    return { state, binding };
  }
  async consume(
    provider: Provider,
    state: string | undefined,
    binding: string | undefined,
    auth: AuthContext | null,
  ) {
    if (!validToken(state) || !validToken(binding))
      throw new AppError(
        'INVALID_OAUTH_STATE',
        'Login expired or could not be verified. Please try again.',
        400,
      );
    const transaction = await this.repository.consumeTransaction(
      hashToken(state),
      hashToken(binding),
      provider,
    );
    if (!transaction)
      throw new AppError(
        'INVALID_OAUTH_STATE',
        'Login expired or was already used. Please try again.',
        400,
      );
    if (
      transaction.intent === 'link' &&
      (!auth ||
        auth.user._id !== transaction.userId ||
        auth.session._id !== transaction.sessionHash)
    ) {
      throw new AppError('SESSION_EXPIRED', 'Sign in again before linking this account.', 401);
    }
    return transaction;
  }
  async signIn(identity: ProviderIdentity, oldSession: AuthContext | null) {
    const userId = await this.repository.resolveIdentity(identity, null);
    const user = await this.repository.findUser(userId);
    if (!user || user.status !== 'active')
      throw new AppError('ACCOUNT_DISABLED', 'This account is unavailable.', 403);
    const token = randomToken();
    const expiresAt = new Date(Date.now() + SESSION_SECONDS * 1000);
    await this.repository.createSession(
      {
        _id: hashToken(token),
        userId,
        createdAt: new Date(),
        expiresAt,
      },
      oldSession?.session._id,
    );
    return { token, user, expiresAt };
  }
  async linkIdentity(identity: ProviderIdentity, userId: string, sessionHash: string) {
    return this.repository.resolveIdentity(identity, userId, sessionHash);
  }
  async logout(auth: AuthContext | null) {
    if (auth) await this.repository.revokeSession(auth.session._id);
  }
  async completeOnboarding(auth: AuthContext, name: string) {
    const result = await this.repository.completeOnboarding(auth.user._id, name);
    if (!result.matchedCount) throw new AppError('SESSION_EXPIRED', 'Please sign in again.', 401);
  }
}
