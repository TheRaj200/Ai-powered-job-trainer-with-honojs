import passport, { type AuthenticateOptions } from 'passport';
import type { Provider } from '@interview-trainer/contracts';
import { z } from 'zod';
import { AppError } from '../../lib/errors.js';
import type { ProviderIdentity } from '../../modules/auth/auth.model.js';

const identitySchema = z.object({
  provider: z.enum(['google', 'github']),
  providerId: z.string().min(1),
  name: z.string().min(1).max(200),
  avatarUrl: z.string().url().nullable(),
  email: z.string().email().nullable(),
  emailVerified: z.boolean(),
});
export type PassportResult =
  { kind: 'redirect'; url: string } | { kind: 'identity'; identity: ProviderIdentity };
export interface OAuthGateway {
  enabled(provider: Provider): boolean;
  run(provider: Provider, url: string, options?: AuthenticateOptions): Promise<PassportResult>;
}

/** A deliberately small Connect bridge for these redirect-based strategies only.
 * No raw Node response is written: Hono owns cookies, headers, and error handling.
 * A custom callback + session:false avoids Express session/request dependencies.
 */
export class PassportGateway implements OAuthGateway {
  constructor(
    private readonly instance: InstanceType<typeof passport.Passport> = new passport.Passport(),
    private readonly providers: Provider[] = [],
  ) {}
  enabled(provider: Provider) {
    return this.providers.includes(provider);
  }
  run(provider: Provider, url: string, options: AuthenticateOptions = {}): Promise<PassportResult> {
    if (!this.enabled(provider))
      throw new AppError(
        'PROVIDER_UNAVAILABLE',
        'This sign-in provider is not configured yet.',
        503,
      );
    return new Promise((resolve, reject) => {
      const timeout = setTimeout(
        () =>
          finish(
            new AppError('PROVIDER_TIMEOUT', 'The provider took too long. Please try again.', 504),
          ),
        20_000,
      );
      let settled = false;
      function finish(error: unknown, result?: PassportResult) {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        if (error)
          reject(
            error instanceof AppError
              ? error
              : new AppError(
                  'PROVIDER_ERROR',
                  'Sign-in provider could not complete the request.',
                  502,
                ),
          );
        else if (result) resolve(result);
        else reject(new AppError('AUTH_FAILED', 'Sign-in could not be completed.', 401));
      }
      const parsed = new URL(url);
      const req = {
        method: 'GET',
        url: parsed.pathname + parsed.search,
        query: Object.fromEntries(parsed.searchParams),
        headers: {},
        body: undefined,
      };
      const headers = new Headers();
      const res = {
        statusCode: 200,
        setHeader(name: string, value: string | number) {
          headers.set(name, String(value));
        },
        end() {
          const location = headers.get('location');
          if (location && this.statusCode >= 300 && this.statusCode < 400)
            finish(null, { kind: 'redirect', url: location });
          else finish(new AppError('AUTH_FAILED', 'Sign-in could not be completed.', 401));
        },
      };
      try {
        const middleware = this.instance.authenticate(
          provider,
          { ...options, session: false },
          (error: unknown, user: unknown) => {
            if (error) return finish(error);
            if (!user)
              return finish(new AppError('AUTH_DENIED', 'Sign-in was cancelled or denied.', 401));
            const identity = identitySchema.safeParse(user);
            if (!identity.success || identity.data.provider !== provider)
              return finish(
                new AppError(
                  'INVALID_PROVIDER_PROFILE',
                  'The provider returned an invalid profile.',
                  502,
                ),
              );
            finish(null, { kind: 'identity', identity: identity.data });
          },
        );
        // Only this adapter bridges the Express-shaped types. Business code remains Hono-independent.
        middleware(
          req as Parameters<typeof middleware>[0],
          res as unknown as Parameters<typeof middleware>[1],
          (error?: unknown) => finish(error),
        );
      } catch (error) {
        finish(error);
      }
    });
  }
}
