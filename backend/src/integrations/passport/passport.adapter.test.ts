import { afterEach, describe, expect, it, vi } from 'vitest';
import nock from 'nock';
import { createProviders } from './providers.js';
import { readEnv } from '../../config/env.js';

const env = readEnv({
  NODE_ENV: 'test',
  APP_ORIGIN: 'http://localhost:5173',
  MONGODB_URI: 'mongodb://localhost/test',
  GOOGLE_CLIENT_ID: 'test-google',
  GOOGLE_CLIENT_SECRET: 'test-secret',
  GITHUB_CLIENT_ID: 'test-github',
  GITHUB_CLIENT_SECRET: 'test-secret',
});
afterEach(() => {
  nock.cleanAll();
  vi.restoreAllMocks();
});
describe('Passport to Hono bridge with real provider strategies', () => {
  it('generates Google and GitHub authorization redirects without an Express session', async () => {
    const providers = createProviders(env);
    try {
      for (const provider of ['google', 'github'] as const) {
        const result = await providers.gateway.run(
          provider,
          `${env.APP_ORIGIN}/api/auth/${provider}/start`,
          { state: 'browser-bound-state' },
        );
        expect(result.kind).toBe('redirect');
        if (result.kind !== 'redirect') throw new Error('Expected redirect');
        const url = new URL(result.url);
        expect(url.searchParams.get('state')).toBe('browser-bound-state');
        expect(url.searchParams.get('redirect_uri')).toBe(
          `${env.APP_ORIGIN}/api/auth/${provider}/callback`,
        );
        expect(url.searchParams.get('scope')).not.toContain('repo');
      }
    } finally {
      providers.close();
    }
  });
  it('exchanges a Google code and returns a normalized identity, without returning provider tokens', async () => {
    const token = nock('https://www.googleapis.com')
      .post('/oauth2/v4/token')
      .reply(200, { access_token: 'private-provider-token', token_type: 'Bearer' });
    const profile = nock('https://www.googleapis.com')
      .get('/oauth2/v3/userinfo')
      .query(true)
      .reply(200, {
        sub: 'google-123',
        name: 'Test Learner',
        picture: 'https://example.com/avatar.png',
        email: 'learner@example.com',
        email_verified: true,
      });
    const providers = createProviders(env);
    try {
      const result = await providers.gateway.run(
        'google',
        `${env.APP_ORIGIN}/api/auth/google/callback?code=test-code`,
      );
      expect(result).toMatchObject({
        kind: 'identity',
        identity: { provider: 'google', providerId: 'google-123', emailVerified: true },
      });
      expect(JSON.stringify(result)).not.toContain('private-provider-token');
      expect(token.isDone() && profile.isDone()).toBe(true);
    } finally {
      providers.close();
    }
  });
  it('handles GitHub private verified email using the real strategy token exchange', async () => {
    nock('https://github.com')
      .post('/login/oauth/access_token')
      .reply(200, { access_token: 'github-token', token_type: 'bearer' });
    vi.spyOn(globalThis, 'fetch').mockImplementation(
      async (input) =>
        new Response(
          JSON.stringify(
            String(input).endsWith('/emails')
              ? [{ email: 'private@example.com', verified: true, primary: true }]
              : {
                  id: 42,
                  login: 'learner',
                  name: null,
                  avatar_url: 'https://example.com/avatar.png',
                },
          ),
          { status: 200 },
        ),
    );
    const providers = createProviders(env);
    try {
      const result = await providers.gateway.run(
        'github',
        `${env.APP_ORIGIN}/api/auth/github/callback?code=test-code`,
      );
      expect(result).toMatchObject({
        kind: 'identity',
        identity: { providerId: '42', email: 'private@example.com', emailVerified: true },
      });
    } finally {
      providers.close();
    }
  });
  it('turns malformed provider data into a safe rejected promise', async () => {
    nock('https://github.com')
      .post('/login/oauth/access_token')
      .reply(200, { access_token: 'secret-token' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('not-json', { status: 200 }));
    const providers = createProviders(env);
    try {
      await expect(
        providers.gateway.run(
          'github',
          `${env.APP_ORIGIN}/api/auth/github/callback?code=test-code`,
        ),
      ).rejects.toMatchObject({ code: 'PROVIDER_ERROR' });
    } finally {
      providers.close();
    }
  });
});
