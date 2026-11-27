import passport from 'passport';
import { Strategy as GoogleStrategy } from 'passport-google-oauth20';
import { Strategy as GitHubStrategy, type Profile as GitHubProfile } from 'passport-github2';
import { Agent } from 'node:https';
import type { ClientRequest, RequestOptions } from 'node:http';
import { z } from 'zod';
import type { Provider } from '@interview-trainer/contracts';
import type { Env } from '../../config/env.js';
import { PassportGateway } from './passport.adapter.js';

class BoundedAgent extends Agent {
  addRequest(request: ClientRequest, options: RequestOptions) {
    const timer = setTimeout(() => request.destroy(new Error('Provider request timeout')), 12_000);
    request.once('close', () => clearTimeout(timer));
    // Node exposes addRequest at runtime but its public typings omit this extension hook.
    (
      Agent.prototype as unknown as {
        addRequest(request: ClientRequest, options: RequestOptions): void;
      }
    ).addRequest.call(this, request, options);
  }
}
const githubProfile = z.object({
  id: z.number().int(),
  login: z.string(),
  name: z.string().nullable(),
  avatar_url: z.string().url(),
});
const githubEmails = z.array(
  z.object({ email: z.string().email(), verified: z.boolean(), primary: z.boolean() }),
);

export function createProviders(env: Env) {
  const instance = new passport.Passport();
  const enabled: Provider[] = [];
  const agent = new BoundedAgent({ keepAlive: true, maxSockets: 10 });
  function register(provider: Provider, strategy: GoogleStrategy | GitHubStrategy) {
    // passport-oauth2 exposes the OAuth client on strategies; isolate this library boundary.
    (strategy as unknown as { _oauth2: { setAgent(agent: Agent): void } })._oauth2.setAgent(agent);
    instance.use(provider, strategy);
    enabled.push(provider);
  }
  if (env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET) {
    register(
      'google',
      new GoogleStrategy(
        {
          clientID: env.GOOGLE_CLIENT_ID,
          clientSecret: env.GOOGLE_CLIENT_SECRET,
          callbackURL: `${env.APP_ORIGIN}/api/auth/google/callback`,
          scope: ['profile', 'email'],
        },
        (_accessToken, _refreshToken, profile, done) => {
          const email = profile.emails?.find((e) => e.verified === true);
          done(null, {
            provider: 'google',
            providerId: profile.id,
            name: profile.displayName || 'Learner',
            avatarUrl: profile.photos?.[0]?.value ?? null,
            email: email?.value ?? null,
            emailVerified: !!email,
          });
        },
      ),
    );
  }
  if (env.GITHUB_CLIENT_ID && env.GITHUB_CLIENT_SECRET) {
    const strategy = new GitHubStrategy(
      {
        clientID: env.GITHUB_CLIENT_ID,
        clientSecret: env.GITHUB_CLIENT_SECRET,
        callbackURL: `${env.APP_ORIGIN}/api/auth/github/callback`,
        scope: ['user:email'],
        userAgent: 'interview-trainer',
      },
      (
        _accessToken: string,
        _refreshToken: string,
        profile: GitHubProfile,
        done: (error: Error | null, user?: unknown) => void,
      ) => {
        const email = (
          profile.emails as Array<{ value: string; verified?: boolean }> | undefined
        )?.find((e) => e.verified);
        done(null, {
          provider: 'github',
          providerId: profile.id,
          name: profile.displayName || profile.username || 'Learner',
          avatarUrl: profile.photos?.[0]?.value ?? null,
          email: email?.value ?? null,
          emailVerified: !!email,
        });
      },
    );
    // The package's email parser throws on malformed JSON inside a callback. Use bounded,
    // validated profile requests and preserve verification status rather than trusting public email.
    strategy.userProfile = (accessToken, done) => {
      void (async () => {
        const headers = {
          Authorization: `Bearer ${accessToken}`,
          Accept: 'application/vnd.github+json',
          'User-Agent': 'interview-trainer',
        };
        const [profileResponse, emailsResponse] = await Promise.all([
          fetch('https://api.github.com/user', { headers, signal: AbortSignal.timeout(10_000) }),
          fetch('https://api.github.com/user/emails', {
            headers,
            signal: AbortSignal.timeout(10_000),
          }),
        ]);
        if (!profileResponse.ok || !emailsResponse.ok)
          throw new Error('GitHub profile unavailable');
        const profile = githubProfile.parse(await profileResponse.json());
        const emails = githubEmails.parse(await emailsResponse.json());
        const email = emails.find((e) => e.primary && e.verified) ?? emails.find((e) => e.verified);
        return {
          provider: 'github',
          id: String(profile.id),
          username: profile.login,
          displayName: profile.name ?? profile.login,
          photos: [{ value: profile.avatar_url }],
          emails: email ? [{ value: email.email, verified: true }] : [],
        };
      })().then(
        (profile) => done(null, profile),
        () => done(new Error('GitHub profile unavailable')),
      );
    };
    register('github', strategy);
  }
  return { gateway: new PassportGateway(instance, enabled), close: () => agent.destroy() };
}
