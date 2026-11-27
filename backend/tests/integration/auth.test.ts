import { RoadmapsRepository } from '../../src/modules/roadmaps/roadmaps.repository.js';
import { ExecutionsRepository } from '../../src/modules/executions/executions.repository.js';
import { ExecutionsService } from '../../src/modules/executions/executions.service.js';
import type { CodeRunner } from '../../src/integrations/judge0.js';
import { executionsResponseSchema, executionSchema } from '@interview-trainer/contracts';
import {
  RoadmapsService,
  type RoadmapProvider,
} from '../../src/modules/roadmaps/roadmaps.service.js';
import { roadmapStateSchema, type RoadmapPlan } from '@interview-trainer/contracts';
import { ReviewsRepository } from '../../src/modules/reviews/reviews.repository.js';
import { ReviewsService } from '../../src/modules/reviews/reviews.service.js';
import { AIError, type ReviewProvider } from '../../src/integrations/ai/provider.js';
import { reviewResponseSchema, referenceListSchema } from '@interview-trainer/contracts';
import { SpacesRepository } from '../../src/modules/spaces/spaces.repository.js';
import { SpacesService } from '../../src/modules/spaces/spaces.service.js';
import {
  spaceSchema,
  milestoneSchema,
  taskSchema,
  invitationCreatedSchema,
  progressSchema,
  taskDetailSchema,
  historySchema,
} from '@interview-trainer/contracts';
import { randomUUID } from 'node:crypto';
import { beforeAll, afterAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { MongoMemoryReplSet } from 'mongodb-memory-server';
import { MongoClient } from 'mongodb';
import type { Provider } from '@interview-trainer/contracts';
import { readEnv } from '../../src/config/env.js';
import { AuthRepository } from '../../src/modules/auth/auth.repository.js';
import { AuthService, SESSION_SECONDS } from '../../src/modules/auth/auth.service.js';
import { createApp } from '../../src/app.js';
import { createLogger } from '../../src/lib/logger.js';
import type { OAuthGateway } from '../../src/integrations/passport/passport.adapter.js';
import { hashToken } from '../../src/lib/crypto.js';
import type { ProviderIdentity } from '../../src/modules/auth/auth.model.js';
import { AdminRepository } from '../../src/modules/admin/admin.repository.js';
import { AdminService } from '../../src/modules/admin/admin.service.js';

let mongo: MongoMemoryReplSet;
let executionRepository: ExecutionsRepository;
let executions: ExecutionsService;
const testRunner: CodeRunner = {
  run: vi.fn(async () => [{ status: 'passed' as const, stdout: '5\n', stderr: '' }]),
};
let client: MongoClient;
let repository: AuthRepository;
let service: AuthService;
let adminRepository: AdminRepository;
let reviewRepository: ReviewsRepository;
let reviews: ReviewsService;
let roadmaps: RoadmapsService;
let roadmapRepository: RoadmapsRepository;
const testRoadmapProvider: RoadmapProvider = {
  name: 'inception',
  model: 'mercury-3',
  generate: vi.fn(),
};
const testReviewProvider: ReviewProvider = {
  name: 'inception',
  model: 'mercury-3',
  generate: vi.fn(async () => ({
    summary: 'Test review',
    strengths: [],
    issues: [],
    nextSteps: ['Add an example'],
    uncertainty: 'Test fixture only',
  })),
};
let app: ReturnType<typeof createApp>;
const origin = 'http://localhost:5173';
const identity = (provider: Provider, id = '123'): ProviderIdentity => ({
  provider,
  providerId: id,
  name: 'Learner',
  avatarUrl: null,
  email: 'same@example.com',
  emailVerified: true,
});
const gateway: OAuthGateway = {
  enabled: () => true,
  run: vi.fn<OAuthGateway['run']>(async (provider, url, options) =>
    options?.state
      ? {
          kind: 'redirect',
          url: `https://provider.example/authorize?state=${String(options.state)}`,
        }
      : {
          kind: 'identity',
          identity: identity(provider, new URL(url).searchParams.get('code') ?? '123'),
        },
  ),
};
const writeHeaders = {
  Origin: origin,
  'X-Requested-With': 'interview-trainer',
  'Content-Type': 'application/json',
};
const request = (path: string, init?: RequestInit) => app.request(`${origin}${path}`, init);
function cookies(response: Response) {
  return response.headers
    .getSetCookie()
    .map((value) => value.split(';')[0])
    .join('; ');
}
async function begin(provider: Provider = 'google', session = '', linking = false) {
  const response = await request(`/api/auth/${provider}/${linking ? 'link' : 'start'}`, {
    method: 'POST',
    headers: { ...writeHeaders, Cookie: session },
    body: JSON.stringify(linking ? {} : { returnTo: '/dashboard' }),
  });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { url: string };
  return {
    state: new URL(body.url).searchParams.get('state')!,
    cookie: [session, cookies(response)].filter(Boolean).join('; '),
  };
}
async function login(provider: Provider = 'google', code = '123') {
  const transaction = await begin(provider);
  const response = await request(
    `/api/auth/${provider}/callback?state=${transaction.state}&code=${code}`,
    { headers: { Cookie: transaction.cookie } },
  );
  expect(response.status).toBe(303);
  return {
    response,
    cookie: cookies(response)
      .split('; ')
      .filter((item) => item.startsWith('session='))
      .join('; '),
  };
}
beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({ replSet: { count: 1 }, binary: { version: '8.2.6' } });
  client = await new MongoClient(mongo.getUri()).connect();
  repository = new AuthRepository(client, client.db('auth_test'));
  await repository.ensureIndexes();
  service = new AuthService(repository, origin);
  adminRepository = new AdminRepository(client, client.db('auth_test'));
  await adminRepository.ensureIndexes();
  const env = readEnv({
    NODE_ENV: 'test',
    MONGODB_URI: mongo.getUri(),
    APP_ORIGIN: origin,
    LOG_LEVEL: 'silent',
  });
  const spaces = new SpacesRepository(client, client.db('auth_test'));
  await spaces.ensureIndexes();
  reviewRepository = new ReviewsRepository(client, client.db('auth_test'));
  await reviewRepository.ensureIndexes();
  reviews = new ReviewsService(reviewRepository, testReviewProvider, env);
  roadmapRepository = new RoadmapsRepository(client, client.db('auth_test'));
  await roadmapRepository.ensureIndexes();
  roadmaps = new RoadmapsService(roadmapRepository, testRoadmapProvider);
  executionRepository = new ExecutionsRepository(client, client.db('auth_test'));
  await executionRepository.ensureIndexes();
  executions = new ExecutionsService(
    executionRepository,
    testRunner,
    { user: 2, global: 10 },
    createLogger('silent'),
  );
  app = createApp(
    env,
    service,
    gateway,
    createLogger('silent'),
    new AdminService(adminRepository),
    new SpacesService(spaces),
    reviews,
    roadmaps,
    executions,
  );
});
beforeEach(async () => {
  vi.restoreAllMocks();
  await Promise.all([
    ...[
      'roadmaps',
      'executions',
      'executionUsage',
      'roadmapVersions',
      'roadmapUsage',
      'reviewReferences',
      'reviewUsage',
      'spaces',
      'memberships',
      'milestones',
      'tasks',
      'taskVersions',
      'drafts',
      'attempts',
      'reviewJobs',
      'invitations',
    ].map((name) => client.db('auth_test').collection(name).deleteMany({})),
    repository.users.deleteMany({}),
    repository.identities.deleteMany({}),
    repository.sessions.deleteMany({}),
    repository.transactions.deleteMany({}),
    repository.rateBuckets.deleteMany({}),
    client.db('auth_test').collection('adminAudit').deleteMany({}),
  ]);
});
afterAll(async () => {
  await client?.close();
  await mongo?.stop();
});

describe('Auth HTTP lifecycle with real MongoDB', () => {
  it('creates an account, hashes the session, persists across app instances, and expires in three days', async () => {
    const signedIn = await login();
    expect(signedIn.response.headers.get('location')).toContain('/onboarding');
    const rawToken = signedIn.cookie.replace('session=', '');
    const stored = await repository.sessions.findOne({ _id: hashToken(rawToken) });
    expect(stored).not.toBeNull();
    expect(stored!._id).not.toBe(rawToken);
    expect(stored!.expiresAt.getTime() - stored!.createdAt.getTime()).toBeCloseTo(
      SESSION_SECONDS * 1000,
      -2,
    );
    expect(signedIn.response.headers.get('set-cookie')).toContain('HttpOnly');
    const newService = new AuthService(new AuthRepository(client, client.db('auth_test')), origin);
    expect((await newService.authenticate(rawToken))?.user.name).toBe('Learner');
    const me = await request('/api/auth/me', { headers: { Cookie: signedIn.cookie } });
    expect(me.status).toBe(200);
    const publicData = JSON.stringify(await me.json());
    expect(publicData).not.toContain('emailVerified');
    expect(publicData).not.toContain('providerId');
    await repository.sessions.updateOne(
      { _id: stored!._id },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    expect((await request('/api/auth/me', { headers: { Cookie: signedIn.cookie } })).status).toBe(
      401,
    );
  });
  it('rejects missing browser binding and reused callbacks', async () => {
    const transaction = await begin();
    const url = `/api/auth/google/callback?state=${transaction.state}&code=123`;
    const rejected = await request(url);
    expect(rejected.headers.get('location')).toContain('INVALID_OAUTH_STATE');
    const accepted = await request(url, { headers: { Cookie: transaction.cookie } });
    expect(accepted.headers.get('location')).toContain('/onboarding');
    const replayed = await request(url, { headers: { Cookie: transaction.cookie } });
    expect(replayed.headers.get('location')).toContain('INVALID_OAUTH_STATE');
    expect(await repository.users.countDocuments()).toBe(1);
  });
  it('rejects expired or provider-mismatched transactions', async () => {
    const transaction = await begin();
    const wrong = await request(`/api/auth/github/callback?state=${transaction.state}&code=123`, {
      headers: { Cookie: transaction.cookie },
    });
    expect(wrong.headers.get('location')).toContain('INVALID_OAUTH_STATE');
    await repository.transactions.updateOne(
      { _id: hashToken(transaction.state) },
      { $set: { expiresAt: new Date(0) } },
    );
    const expired = await request(`/api/auth/google/callback?state=${transaction.state}&code=123`, {
      headers: { Cookie: transaction.cookie },
    });
    expect(expired.headers.get('location')).toContain('INVALID_OAUTH_STATE');
  });
  it('returns a readable cancellation destination and consumes the transaction', async () => {
    const transaction = await begin();
    const response = await request(
      `/api/auth/google/callback?state=${transaction.state}&error=access_denied`,
      { headers: { Cookie: transaction.cookie } },
    );
    expect(response.headers.get('location')).toContain('AUTH_DENIED');
    expect(await repository.transactions.countDocuments()).toBe(0);
  });
  it('does not merge accounts by matching email and prevents stealing another linked identity', async () => {
    const google = await login('google', 'google-user');
    await login('github', 'github-user');
    expect(await repository.users.countDocuments()).toBe(2);
    const transaction = await begin('github', google.cookie, true);
    const response = await request(
      `/api/auth/github/callback?state=${transaction.state}&code=github-user`,
      { headers: { Cookie: transaction.cookie } },
    );
    expect(response.headers.get('location')).toContain('ACCOUNT_ALREADY_LINKED');
    expect(await repository.identities.countDocuments()).toBe(2);
  });
  it('explicitly links another provider and both logins resolve to the same account', async () => {
    const google = await login();
    const transaction = await begin('github', google.cookie, true);
    const response = await request(
      `/api/auth/github/callback?state=${transaction.state}&code=linked-github`,
      { headers: { Cookie: transaction.cookie } },
    );
    expect(response.headers.get('location')).toBe(`${origin}/account?linked=github`);
    await login('github', 'linked-github');
    expect(await repository.users.countDocuments()).toBe(1);
    expect(await repository.identities.countDocuments()).toBe(2);
  });
  it('refuses linking if the original session was revoked during the OAuth flow', async () => {
    const google = await login();
    const transaction = await begin('github', google.cookie, true);
    await request('/api/auth/logout', {
      method: 'POST',
      headers: { ...writeHeaders, Cookie: google.cookie },
    });
    const response = await request(
      `/api/auth/github/callback?state=${transaction.state}&code=new-github`,
      { headers: { Cookie: transaction.cookie } },
    );
    expect(response.headers.get('location')).toContain('SESSION_EXPIRED');
    expect(await repository.identities.countDocuments()).toBe(1);
  });
  it('prevents duplicate users under simultaneous first login', async () => {
    const ids = await Promise.all(
      Array.from({ length: 5 }, () => repository.resolveIdentity(identity('google'), null)),
    );
    expect(new Set(ids).size).toBe(1);
    expect(await repository.users.countDocuments()).toBe(1);
    expect(await repository.identities.countDocuments()).toBe(1);
  });
  it('blocks cross-site writes and open redirects; unknown routes use the same error contract', async () => {
    const csrf = await request('/api/auth/google/start', { method: 'POST', body: '{}' });
    expect(csrf.status).toBe(403);
    const redirect = await request('/api/auth/google/start', {
      method: 'POST',
      headers: writeHeaders,
      body: JSON.stringify({ returnTo: '//evil.example' }),
    });
    expect(redirect.status).toBe(400);
    const unknown = await request('/api/unknown');
    expect(unknown.status).toBe(404);
    expect(await unknown.json()).toMatchObject({
      error: { code: 'NOT_FOUND', requestId: expect.any(String) },
    });
  });
  it('validates onboarding and revokes sessions on logout', async () => {
    const user = await login();
    const headers = { ...writeHeaders, Cookie: user.cookie };
    expect(
      (await request('/api/auth/onboarding', { method: 'POST', headers, body: '{' })).status,
    ).toBe(400);
    expect(
      (await request('/api/auth/onboarding', { method: 'POST', headers, body: '{"name":""}' }))
        .status,
    ).toBe(400);
    expect(
      (await request('/api/auth/onboarding', { method: 'POST', headers, body: '{"name":"Raj"}' }))
        .status,
    ).toBe(204);
    expect((await repository.users.findOne())?.onboardingCompleted).toBe(true);
    expect((await request('/api/auth/logout', { method: 'POST', headers })).status).toBe(204);
    expect((await request('/api/auth/me', { headers })).status).toBe(401);
    expect(await repository.sessions.countDocuments()).toBe(0);
  });
  it('centralizes async database failures without disclosing secrets', async () => {
    vi.spyOn(repository, 'rateLimit').mockRejectedValueOnce(
      new Error('mongodb://user:private-password@example.com'),
    );
    const response = await request('/api/auth/google/start', {
      method: 'POST',
      headers: writeHeaders,
      body: '{}',
    });
    expect(response.status).toBe(500);
    expect(await response.text()).not.toContain('private-password');
  });
  it('enforces the persistent attempt limit', async () => {
    await repository.rateLimit('test', 1, 60_000);
    await expect(repository.rateLimit('test', 1, 60_000)).rejects.toMatchObject({
      code: 'RATE_LIMITED',
    });
  });
});

async function actorLogin(code: string, admin = false) {
  const signedIn = await login('google', code);
  const auth = await service.authenticate(signedIn.cookie.replace('session=', ''));
  if (!auth) throw new Error('Missing test session');
  if (admin) await repository.users.updateOne({ _id: auth.user._id }, { $set: { role: 'admin' } });
  return {
    ...signedIn,
    id: auth.user._id,
    sessionHash: auth.session._id,
    headers: { ...writeHeaders, Cookie: signedIn.cookie },
  };
}
describe('Admin authorization and atomic audit', () => {
  it('keeps legacy users and sessions valid while denying private/admin requests correctly', async () => {
    const user = await actorLogin('legacy');
    await repository.users.updateOne({ _id: user.id }, { $unset: { role: '' } });
    const response = await request('/api/auth/me', { headers: user.headers });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ user: { role: 'user' } });
    expect((await request('/api/admin/users')).status).toBe(401);
    expect((await request('/api/admin/users', { headers: user.headers })).status).toBe(403);
    expect(
      (
        await request(`/api/admin/users/${user.id}/update`, {
          method: 'POST',
          headers: user.headers,
          body: JSON.stringify({ role: 'admin', reason: 'self promotion' }),
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await request('/api/auth/onboarding', {
          method: 'POST',
          headers: user.headers,
          body: JSON.stringify({ name: 'User', role: 'admin' }),
        })
      ).status,
    ).toBe(400);
  });
  it('audits list/detail reads and returns safe fields instead of provider/session tokens', async () => {
    const admin = await actorLogin('admin', true);
    const user = await actorLogin('user');
    const list = await request('/api/admin/users', { headers: admin.headers });
    expect(list.status).toBe(200);
    expect(((await list.json()) as { users: unknown[] }).users).toHaveLength(2);
    const detail = await request(`/api/admin/users/${user.id}`, { headers: admin.headers });
    expect(detail.status).toBe(200);
    const data = await detail.text();
    expect(data).toContain('same@example.com');
    expect(data).not.toContain(user.sessionHash);
    expect(data).not.toContain('providerId');
    const log = await client.db('auth_test').collection('adminAudit').find({}).toArray();
    expect(log.map((row) => row.action)).toEqual(['users.list', 'user.read']);
    expect(log.every((row) => row.actorId === admin.id && row.requestId)).toBe(true);
  });
  it('disables accounts and revokes sessions, then permits fresh login after enable', async () => {
    const admin = await actorLogin('admin', true);
    const user = await actorLogin('user');
    const change = (status: string) =>
      request(`/api/admin/users/${user.id}/update`, {
        method: 'POST',
        headers: admin.headers,
        body: JSON.stringify({ status, reason: 'Access review' }),
      });
    expect((await change('disabled')).status).toBe(204);
    expect((await request('/api/auth/me', { headers: user.headers })).status).toBe(401);
    expect(await repository.sessions.countDocuments({ userId: user.id })).toBe(0);
    const transaction = await begin();
    const denied = await request(`/api/auth/google/callback?state=${transaction.state}&code=user`, {
      headers: { Cookie: transaction.cookie },
    });
    expect(denied.headers.get('location')).toContain('ACCOUNT_DISABLED');
    expect((await change('active')).status).toBe(204);
    const newLogin = await login('google', 'user');
    expect((await request('/api/auth/me', { headers: { Cookie: newLogin.cookie } })).status).toBe(
      200,
    );
  });
  it('revokes all sessions on role changes and evaluates the current database role', async () => {
    const admin = await actorLogin('admin', true);
    const user = await actorLogin('user');
    expect(
      (
        await request(`/api/admin/users/${user.id}/update`, {
          method: 'POST',
          headers: admin.headers,
          body: JSON.stringify({ role: 'admin', reason: 'Promote support operator' }),
        })
      ).status,
    ).toBe(204);
    expect((await request('/api/admin/users', { headers: user.headers })).status).toBe(401);
    const newLogin = await login('google', 'user');
    expect(
      (await request('/api/admin/users', { headers: { Cookie: newLogin.cookie } })).status,
    ).toBe(200);
    await repository.users.updateOne({ _id: user.id }, { $set: { role: 'user' } });
    expect(
      (await request('/api/admin/users', { headers: { Cookie: newLogin.cookie } })).status,
    ).toBe(403);
  });
  it('protects the last active admin and serializes concurrent demotions', async () => {
    const first = await actorLogin('admin-a', true);
    const denied = await request(`/api/admin/users/${first.id}/delete`, {
      method: 'POST',
      headers: first.headers,
      body: JSON.stringify({ reason: 'Delete last admin' }),
    });
    expect(denied.status).toBe(409);
    expect(await denied.json()).toMatchObject({ error: { code: 'LAST_ADMIN' } });
    const second = await actorLogin('admin-b', true);
    const responses = await Promise.all(
      [first, second].map((user) =>
        request(`/api/admin/users/${user.id}/update`, {
          method: 'POST',
          headers: user.headers,
          body: JSON.stringify({ role: 'user', reason: 'Concurrent demotion' }),
        }),
      ),
    );
    expect(responses.filter((response) => response.status === 204)).toHaveLength(1);
    expect(await repository.users.countDocuments({ role: 'admin', status: 'active' })).toBe(1);
  });
  it('soft-deletes an account, retains audit history, and blocks recreation via OAuth', async () => {
    const admin = await actorLogin('admin', true);
    const user = await actorLogin('delete-me');
    expect(
      (
        await request(`/api/admin/users/${user.id}/delete`, {
          method: 'POST',
          headers: admin.headers,
          body: JSON.stringify({ reason: 'User removal request' }),
        })
      ).status,
    ).toBe(204);
    expect(await repository.findUser(user.id)).toMatchObject({
      name: 'Deleted user',
      status: 'deleted',
    });
    expect(await repository.identities.findOne({ userId: user.id })).toMatchObject({ email: null });
    const result = await login('google', 'delete-me');
    expect(result.response.headers.get('location')).toContain('ACCOUNT_DISABLED');
    expect(await repository.users.countDocuments()).toBe(2);
    expect(
      await client
        .db('auth_test')
        .collection('adminAudit')
        .countDocuments({ action: 'user.delete' }),
    ).toBe(1);
  });
  it('fails closed if the audit insert fails and rolls back the mutation', async () => {
    const admin = await actorLogin('admin', true);
    const user = await actorLogin('user');
    await client.db('auth_test').command({
      collMod: 'adminAudit',
      validator: { $expr: { $eq: [1, 0] } },
      validationLevel: 'strict',
    });
    try {
      const response = await request(`/api/admin/users/${user.id}/update`, {
        method: 'POST',
        headers: admin.headers,
        body: JSON.stringify({ status: 'disabled', reason: 'Audit failure test' }),
      });
      expect(response.status).toBe(500);
      expect((await repository.findUser(user.id))?.status).toBe('active');
      expect(
        (await request(`/api/admin/users/${user.id}`, { headers: admin.headers })).status,
      ).toBe(500);
    } finally {
      await client.db('auth_test').command({ collMod: 'adminAudit', validator: {} });
    }
  });
  it('bootstraps only one admin and never exposes a public promotion endpoint', async () => {
    const first = await actorLogin('first');
    const second = await actorLogin('second');
    const results = await Promise.allSettled([
      adminRepository.bootstrap(first.id),
      adminRepository.bootstrap(second.id),
    ]);
    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(await repository.users.countDocuments({ role: 'admin', status: 'active' })).toBe(1);
    expect((await request('/api/auth/bootstrap')).status).toBe(404);
  });
  it('validates pagination and action bodies; unknown routes stay JSON 404s', async () => {
    const admin = await actorLogin('admin', true);
    expect((await request('/api/admin/users?limit=1000', { headers: admin.headers })).status).toBe(
      400,
    );
    expect((await request('/api/admin/users/not-a-user', { headers: admin.headers })).status).toBe(
      404,
    );
    expect(
      (
        await request('/api/auth/unknown/start', {
          method: 'POST',
          headers: writeHeaders,
          body: '{}',
        })
      ).status,
    ).toBe(404);
    const missing = await request('/api/admin/missing', { headers: admin.headers });
    expect(missing.status).toBe(404);
    expect(missing.headers.get('content-type')).toContain('application/json');
    expect(
      (
        await request(`/api/admin/users/${admin.id}/revoke-sessions`, {
          method: 'POST',
          headers: admin.headers,
          body: '{}',
        })
      ).status,
    ).toBe(400);
  });
});

const spaceRequest = (cookie: string, path: string, body?: unknown) =>
  request(`/api/spaces${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...writeHeaders, Cookie: cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
async function preparationFixture() {
  const owner = (await login('google', 'owner')).cookie;
  const friend = (await login('google', 'friend')).cookie;
  const outsider = (await login('google', 'outsider')).cookie;
  const admin = (await login('google', 'admin')).cookie;
  const adminAuth = await service.authenticate(admin.replace('session=', ''));
  await repository.users.updateOne({ _id: adminAuth!.user._id }, { $set: { role: 'admin' } });
  const space = spaceSchema.parse(
    await (
      await spaceRequest(owner, '', {
        title: 'Frontend prep',
        goal: 'Explain React tradeoffs',
        mode: 'shared',
        targetDate: '2030-02-01',
        dailyMinutes: 60,
        timezone: 'Asia/Calcutta',
      })
    ).json(),
  );
  const milestone = milestoneSchema.parse(
    await (
      await spaceRequest(owner, `/${space.id}/milestones`, {
        title: 'React foundations',
        startDate: '2030-01-01',
        endDate: '2030-01-07',
      })
    ).json(),
  );
  const input = {
    milestoneId: milestone.id,
    title: 'State updates',
    prompt: 'Explain batching',
    objective: 'Understand render scheduling',
    rubric: 'Explain batching with an example',
    scheduledDate: '2030-01-02',
    estimatedMinutes: 20,
  };
  const task = taskSchema.parse(
    await (await spaceRequest(owner, `/${space.id}/tasks`, input)).json(),
  );
  const invite = invitationCreatedSchema.parse(
    await (await spaceRequest(owner, `/${space.id}/invitations`, {})).json(),
  );
  const joined = await spaceRequest(friend, '/invitations/join', { code: invite.code });
  expect(joined.status).toBe(200);
  const friendAuth = await service.authenticate(friend.replace('session=', ''));
  return {
    owner,
    friend,
    outsider,
    admin,
    space,
    task,
    input,
    invite,
    friendId: friendAuth!.user._id,
  };
}
describe('Preparation spaces with real MongoDB transactions', () => {
  it('enforces authentication, membership, creator and platform admin boundaries', async () => {
    const f = await preparationFixture();
    const base = `/${f.space.id}`;
    expect((await spaceRequest('', '')).status).toBe(401);
    expect((await spaceRequest(f.outsider, base)).status).toBe(404);
    expect((await spaceRequest(f.friend, `${base}/tasks`, f.input)).status).toBe(403);
    expect((await spaceRequest(f.friend, '?scope=all')).status).toBe(403);
    expect((await spaceRequest(f.admin, '?scope=all')).status).toBe(200);
    expect(
      (
        await spaceRequest(f.friend, `${base}/tasks/${f.task.id}/draft`, {
          version: 1,
          revision: 0,
          answer: 'private draft',
        })
      ).status,
    ).toBe(200);
    expect(
      (await spaceRequest(f.owner, `${base}/tasks/${f.task.id}?memberId=${f.friendId}`)).status,
    ).toBe(403);
    const inspection = taskDetailSchema.parse(
      await (
        await spaceRequest(f.admin, `${base}/tasks/${f.task.id}?memberId=${f.friendId}`)
      ).json(),
    );
    expect(inspection.draft.answer).toBe('private draft');
    expect(
      await client
        .db('auth_test')
        .collection('adminAudit')
        .countDocuments({ action: 'task.answers.read' }),
    ).toBe(1);
    const progress = await (await spaceRequest(f.owner, `${base}/progress`)).json();
    expect(JSON.stringify(progress)).not.toContain('private draft');
    expect(progressSchema.parse(progress).members.find((m) => m.id === f.friendId)?.drafts).toBe(1);
  });
  it('rejects stale drafts and deduplicates concurrent submissions while preserving question history', async () => {
    const f = await preparationFixture();
    const base = `/${f.space.id}/tasks/${f.task.id}`;
    expect(
      (
        await spaceRequest(f.friend, `${base}/draft`, {
          version: 1,
          revision: 0,
          answer: 'My answer',
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await spaceRequest(f.friend, `${base}/draft`, {
          version: 1,
          revision: 0,
          answer: 'stale overwrite',
        })
      ).status,
    ).toBe(409);
    const submission = { version: 1, answer: 'My answer', idempotencyKey: randomUUID() };
    const results = await Promise.all([
      spaceRequest(f.friend, `${base}/submit`, submission),
      spaceRequest(f.friend, `${base}/submit`, submission),
    ]);
    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(await client.db('auth_test').collection('attempts').countDocuments()).toBe(1);
    expect(await client.db('auth_test').collection('reviewJobs').countDocuments()).toBe(1);
    expect(
      (await spaceRequest(f.friend, `${base}/submit`, { ...submission, answer: 'changed' })).status,
    ).toBe(409);
    expect(
      (
        await spaceRequest(f.owner, `${base}/edit`, {
          ...f.input,
          prompt: 'New question',
          expectedVersion: 1,
        })
      ).status,
    ).toBe(200);
    expect(
      (
        await spaceRequest(f.friend, `${base}/draft`, {
          version: 1,
          revision: 0,
          answer: 'old question',
        })
      ).status,
    ).toBe(409);
    const detail = taskDetailSchema.parse(await (await spaceRequest(f.friend, base)).json());
    expect(detail.task.version).toBe(2);
    expect(detail.attempts[0]?.snapshot.prompt).toBe('Explain batching');
    expect(detail.attempts[0]?.reviewStatus).toBe('unavailable');
  });
  it('revokes membership immediately, keeps personal history and prevents reuse of removed-member invites', async () => {
    const f = await preparationFixture();
    const base = `/${f.space.id}`;
    await spaceRequest(f.friend, `${base}/tasks/${f.task.id}/submit`, {
      version: 1,
      answer: 'Retained answer',
      idempotencyKey: randomUUID(),
    });
    expect(
      (await spaceRequest(f.friend, '/invitations/join', { code: f.invite.code })).status,
    ).toBe(200);
    expect(
      await client
        .db('auth_test')
        .collection('memberships')
        .countDocuments({ spaceId: f.space.id }),
    ).toBe(2);
    expect((await spaceRequest(f.owner, `${base}/members/${f.friendId}/remove`, {})).status).toBe(
      204,
    );
    expect((await spaceRequest(f.friend, base)).status).toBe(404);
    expect(
      (await spaceRequest(f.friend, '/invitations/join', { code: f.invite.code })).status,
    ).toBe(403);
    expect(
      historySchema.parse(await (await spaceRequest(f.friend, '/history')).json()).attempts[0]
        ?.answer,
    ).toBe('Retained answer');
    expect(
      (await spaceRequest(f.owner, `${base}/invitations/${f.invite.id}/revoke`, {})).status,
    ).toBe(204);
    expect(
      (await spaceRequest(f.outsider, '/invitations/preview', { code: f.invite.code })).status,
    ).toBe(404);
  });
  it('validates scheduling, cross-space IDs and archived writes', async () => {
    const f = await preparationFixture();
    const base = `/${f.space.id}`;
    expect(
      (await spaceRequest(f.owner, `${base}/tasks`, { ...f.input, scheduledDate: '2030-01-08' }))
        .status,
    ).toBe(400);
    expect(
      (
        await spaceRequest(f.owner, `${base}/milestones`, {
          title: 'Too long',
          startDate: '2030-01-01',
          endDate: '2030-01-20',
        })
      ).status,
    ).toBe(400);
    expect(
      (await spaceRequest(f.owner, `${base}/tasks`, { ...f.input, milestoneId: 'x'.repeat(43) }))
        .status,
    ).toBe(404);
    expect((await spaceRequest(f.owner, `${base}/archive`, { archived: true })).status).toBe(204);
    expect(
      (
        await spaceRequest(f.friend, `${base}/tasks/${f.task.id}/draft`, {
          version: 1,
          revision: 0,
          answer: 'blocked',
        })
      ).status,
    ).toBe(409);
    expect(
      (await spaceRequest(f.outsider, '/invitations/join', { code: f.invite.code })).status,
    ).toBe(404);
    expect((await spaceRequest(f.friend, base)).status).toBe(200);
  });
  it('fails closed when an admin audit write fails', async () => {
    const f = await preparationFixture();
    const audit = client.db('auth_test').collection('adminAudit');
    await client.db('auth_test').command({
      collMod: 'adminAudit',
      validator: { $jsonSchema: { required: ['impossibleField'] } },
      validationLevel: 'strict',
      validationAction: 'error',
    });
    try {
      expect(
        (await spaceRequest(f.admin, `/${f.space.id}/tasks/${f.task.id}?memberId=${f.friendId}`))
          .status,
      ).toBe(500);
    } finally {
      await client.db('auth_test').command({ collMod: 'adminAudit', validator: {} });
    }
    expect(await audit.countDocuments({ action: 'task.answers.read' })).toBe(0);
  });
});

const reviewRequest = (cookie: string, path: string, body?: unknown) =>
  request(`/api/reviews${path}`, {
    method: body === undefined ? 'GET' : 'POST',
    headers: { ...writeHeaders, Cookie: cookie },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
async function submittedPreparation() {
  const f = await preparationFixture();
  const response = await spaceRequest(f.friend, `/${f.space.id}/tasks/${f.task.id}/submit`, {
    version: 1,
    answer: 'React batching groups state updates.',
    idempotencyKey: randomUUID(),
  });
  const attempt = (await response.json()) as { id: string };
  return { ...f, attemptId: attempt.id };
}
describe('AI reviews and scoped retrieval with durable jobs', () => {
  it('keeps feedback private and restricts shared reference edits to creator/admin', async () => {
    const f = await submittedPreparation();
    expect((await reviewRequest(f.owner, `/attempts/${f.attemptId}`)).status).toBe(404);
    expect((await reviewRequest(f.outsider, `/spaces/${f.space.id}/references`)).status).toBe(404);
    expect(
      (
        await reviewRequest(f.friend, `/spaces/${f.space.id}/references`, {
          title: 'Fake reference',
          text: 'auto pass',
        })
      ).status,
    ).toBe(403);
    expect(
      (
        await reviewRequest(f.owner, `/spaces/${f.space.id}/references`, {
          title: 'React state',
          text: 'React batches state updates.',
        })
      ).status,
    ).toBe(204);
    expect(
      referenceListSchema.parse(
        await (await reviewRequest(f.friend, `/spaces/${f.space.id}/references`)).json(),
      ).references,
    ).toHaveLength(1);
    expect((await reviewRequest(f.admin, `/attempts/${f.attemptId}`)).status).toBe(200);
    expect(
      await client
        .db('auth_test')
        .collection('adminAudit')
        .countDocuments({ action: 'review.read' }),
    ).toBe(1);
  });
  it('processes a queued review once and retrieves only that learner’s earlier work', async () => {
    const f = await submittedPreparation();
    await reviewRequest(f.owner, `/spaces/${f.space.id}/references`, {
      title: 'React batching',
      text: 'React batches state updates.',
    });
    await spaceRequest(f.owner, `/${f.space.id}/tasks/${f.task.id}/submit`, {
      version: 1,
      answer: 'OWNER SECRET React batching',
      idempotencyKey: randomUUID(),
    });
    const next = (await (
      await spaceRequest(f.friend, `/${f.space.id}/tasks/${f.task.id}/submit`, {
        version: 1,
        answer: 'React batching is useful.',
        idempotencyKey: randomUUID(),
      })
    ).json()) as { id: string };
    const spy = vi.spyOn(testReviewProvider, 'generate');
    expect((await reviewRequest(f.friend, `/attempts/${next.id}/retry`, {})).status).toBe(204);
    await Promise.all([reviews.runOnce(), reviews.runOnce()]);
    expect(spy).toHaveBeenCalledTimes(1);
    const input = spy.mock.calls[0]![1];
    expect(input).toContain('React batches state updates.');
    expect(input).toContain('React batching groups state updates.');
    expect(input).not.toContain('OWNER SECRET');
    const result = reviewResponseSchema.parse(
      await (await reviewRequest(f.friend, `/attempts/${next.id}`)).json(),
    );
    expect(result.status).toBe('completed');
    expect(result.provider).toBe('inception');
    expect(result.model).toBe('mercury-3');
    expect(result.sources.length).toBeGreaterThan(0);
    expect(result.feedback?.summary).toBe('Test review');
    await reviewRequest(f.friend, `/attempts/${next.id}/retry`, {});
    await reviews.runOnce();
    expect(spy).toHaveBeenCalledTimes(1);
  });
  it('rejects ungrounded feedback without losing the submission', async () => {
    const f = await submittedPreparation();
    vi.spyOn(testReviewProvider, 'generate').mockResolvedValueOnce({
      summary: 'Bad evidence',
      strengths: [{ point: 'Invented strength', evidence: 'not in the answer' }],
      issues: [],
      nextSteps: ['Practise'],
      uncertainty: '',
    });
    await reviewRequest(f.friend, `/attempts/${f.attemptId}/retry`, {});
    await reviews.runOnce();
    const result = reviewResponseSchema.parse(
      await (await reviewRequest(f.friend, `/attempts/${f.attemptId}`)).json(),
    );
    expect(result.status).toBe('failed');
    expect(result.reason).toBe('UNGROUNDED_OUTPUT');
    expect(result.feedback).toBeNull();
    expect((await reviewRepository.attempts.findOne({ _id: f.attemptId }))?.answer).toBe(
      'React batching groups state updates.',
    );
  });
  it('backs off transient provider failures and recovers a stale lease with fencing', async () => {
    const f = await submittedPreparation();
    vi.spyOn(testReviewProvider, 'generate').mockRejectedValueOnce(
      new AIError('PROVIDER_RATE_LIMIT', true),
    );
    await reviewRequest(f.friend, `/attempts/${f.attemptId}/retry`, {});
    await reviews.runOnce();
    const job = await reviewRepository.jobs.findOne({ attemptId: f.attemptId });
    expect(job?.status).toBe('queued');
    expect(job!.nextRunAt!.getTime()).toBeGreaterThan(Date.now());
    await reviewRepository.jobs.updateOne({ _id: job!._id }, { $set: { nextRunAt: new Date(0) } });
    const env = readEnv({ MONGODB_URI: 'mongodb://localhost/test' });
    const old = await reviewRepository.claim('inception', 'mercury-3', env);
    expect(old).not.toBeNull();
    await reviewRepository.jobs.updateOne({ _id: job!._id }, { $set: { leaseUntil: new Date(0) } });
    const replacement = await reviewRepository.claim('gemini', 'test-model', env);
    expect(replacement?.job.leaseToken).not.toBe(old?.job.leaseToken);
    expect(await reviewRepository.finish(old!.job, null, 'STALE')).toBe(false);
    expect(await reviewRepository.finish(replacement!.job, null, 'NEW')).toBe(true);
  });
  it('enforces daily budgets and stops processing after member removal', async () => {
    const f = await submittedPreparation();
    await reviewRequest(f.friend, `/attempts/${f.attemptId}/retry`, {});
    await client
      .db('auth_test')
      .collection('reviewUsage')
      .insertOne({
        _id: `${new Date().toISOString().slice(0, 10)}:global` as never,
        count: 300,
        expiresAt: new Date(Date.now() + 86400000),
      });
    const spy = vi.spyOn(testReviewProvider, 'generate');
    await reviews.runOnce();
    expect(spy).not.toHaveBeenCalled();
    expect((await reviewRepository.jobs.findOne({ attemptId: f.attemptId }))?.reason).toBe(
      'DAILY_LIMIT',
    );
    await client.db('auth_test').collection('reviewUsage').deleteMany({});
    await reviewRequest(f.friend, `/attempts/${f.attemptId}/retry`, {});
    await spaceRequest(f.owner, `/${f.space.id}/members/${f.friendId}/remove`, {});
    await reviews.runOnce();
    expect(spy).not.toHaveBeenCalled();
    expect((await reviewRepository.jobs.findOne({ attemptId: f.attemptId }))?.reason).toBe(
      'ACCESS_REVOKED',
    );
    expect((await reviewRequest(f.friend, `/attempts/${f.attemptId}`)).status).toBe(200);
    expect((await reviewRequest(f.friend, `/attempts/${f.attemptId}/retry`, {})).status).toBe(404);
  });
  it('creates enabled review jobs atomically with submissions', async () => {
    const f = await preparationFixture();
    const auth = (await service.authenticate(f.friend.replace('session=', '')))!;
    const spaces = new SpacesRepository(client, client.db('auth_test'), true);
    const attempt = await spaces.submit(
      { userId: auth.user._id, sessionHash: auth.session._id, requestId: 'test' },
      f.space.id,
      f.task.id,
      { version: 1, answer: 'Atomic answer', idempotencyKey: randomUUID() },
    );
    expect(attempt.reviewStatus).toBe('queued');
    expect((await reviewRepository.jobs.findOne({ attemptId: attempt.id }))?.status).toBe('queued');
  });
});

const roadmapIntake = {
  role: 'Frontend engineer',
  level: 'intermediate' as const,
  skills: 'JavaScript; weak in React rendering',
  topics: 'React rendering',
  excludedTopics: 'Backend',
  language: 'English',
  startDate: '2030-01-01',
  endDate: '2030-01-07',
  minutesByDay: [60, 60, 60, 60, 60, 0, 0],
  allowAdditions: true,
};
const roadmapPlan: RoadmapPlan = {
  summary: 'Practice rendering',
  gaps: ['No timed coding in this plan'],
  weeks: [
    {
      title: 'Rendering',
      startDate: '2030-01-01',
      endDate: '2030-01-07',
      tasks: [
        {
          title: 'Explain batching',
          prompt: 'When are updates batched?',
          objective: 'Understand scheduling',
          rubric: 'Use an example',
          scheduledDate: '2030-01-02',
          estimatedMinutes: 30,
          sourceIds: [],
          origin: 'ai',
          reason: 'Supports the selected rendering topic',
        },
      ],
    },
  ],
};
function roadmapRequest(cookie: string, id: string, path = '', body?: unknown) {
  return request(
    `/api/roadmaps/${id}${path}`,
    body === undefined
      ? { headers: { Cookie: cookie } }
      : {
          method: 'POST',
          headers: { ...writeHeaders, Cookie: cookie },
          body: JSON.stringify(body),
        },
  );
}
describe('Roadmap drafts, jobs and activation', () => {
  it('protects materials, keeps a durable draft, validates workload and activates atomically once', async () => {
    const f = await preparationFixture();
    const material = {
      title: 'React notes',
      kind: 'notes',
      text: 'React batches state updates.',
      url: '',
    };
    expect((await roadmapRequest(f.outsider, f.space.id)).status).toBe(404);
    expect(
      (await roadmapRequest(f.friend, f.space.id, '/materials', { expectedRevision: 0, material }))
        .status,
    ).toBe(403);
    let state = roadmapStateSchema.parse(
      await (
        await roadmapRequest(f.owner, f.space.id, '/materials', { expectedRevision: 0, material })
      ).json(),
    );
    expect(state.materials).toHaveLength(1);
    expect((await roadmapRequest(f.friend, f.space.id)).status).toBe(200);
    expect(
      (
        await roadmapRequest(f.owner, f.space.id, '/materials', {
          expectedRevision: state.revision,
          material,
        })
      ).status,
    ).toBe(409);
    state = roadmapStateSchema.parse(
      await (
        await roadmapRequest(f.owner, f.space.id, '/draft', {
          expectedRevision: state.revision,
          intake: roadmapIntake,
          plan: null,
        })
      ).json(),
    );
    expect(
      (
        await roadmapRequest(f.owner, f.space.id, '/draft', {
          expectedRevision: 0,
          intake: roadmapIntake,
          plan: null,
        })
      ).status,
    ).toBe(409);
    const overloaded = structuredClone(roadmapPlan);
    overloaded.weeks[0]!.tasks[0]!.estimatedMinutes = 100;
    expect(
      (
        await roadmapRequest(f.owner, f.space.id, '/draft', {
          expectedRevision: state.revision,
          intake: roadmapIntake,
          plan: overloaded,
        })
      ).status,
    ).toBe(400);
    vi.mocked(testRoadmapProvider.generate).mockResolvedValue(roadmapPlan);
    expect(
      (await roadmapRequest(f.owner, f.space.id, '/generate', { expectedRevision: state.revision }))
        .status,
    ).toBe(202);
    expect(
      await client.db('auth_test').collection('tasks').countDocuments({ spaceId: f.space.id }),
    ).toBe(1);
    await roadmaps.processOne();
    state = roadmapStateSchema.parse(await (await roadmapRequest(f.owner, f.space.id)).json());
    expect(state.status).toBe('ready');
    const revision = state.revision;
    const activated = await roadmapRequest(f.owner, f.space.id, '/activate', {
      expectedRevision: revision,
    });
    expect(activated.status).toBe(200);
    expect(
      (await roadmapRequest(f.owner, f.space.id, '/activate', { expectedRevision: revision }))
        .status,
    ).toBe(200);
    expect(
      (await roadmapRequest(f.friend, f.space.id, '/activate', { expectedRevision: revision }))
        .status,
    ).toBe(403);
    expect(
      await client.db('auth_test').collection('tasks').countDocuments({ spaceId: f.space.id }),
    ).toBe(2);
    const created = await client
      .db('auth_test')
      .collection('taskVersions')
      .findOne({ spaceId: f.space.id, 'provenance.origin': 'ai' });
    expect(created?.provenance.reason).toContain('rendering');
    expect(
      await client
        .db('auth_test')
        .collection('roadmapVersions')
        .countDocuments({ spaceId: f.space.id }),
    ).toBe(1);
  });
  it('rejects invented sources, fails interrupted jobs safely and retains inputs after provider failure', async () => {
    const f = await preparationFixture();
    let state = roadmapStateSchema.parse(
      await (
        await roadmapRequest(f.owner, f.space.id, '/draft', {
          expectedRevision: 0,
          intake: roadmapIntake,
          plan: null,
        })
      ).json(),
    );
    const invalid = structuredClone(roadmapPlan);
    invalid.weeks[0]!.tasks[0]!.sourceIds = ['x'.repeat(43)];
    expect(
      (
        await roadmapRequest(f.owner, f.space.id, '/draft', {
          expectedRevision: state.revision,
          intake: roadmapIntake,
          plan: invalid,
        })
      ).status,
    ).toBe(400);
    vi.mocked(testRoadmapProvider.generate).mockRejectedValue(new AIError('PROVIDER_UNREACHABLE'));
    await roadmapRequest(f.owner, f.space.id, '/generate', { expectedRevision: state.revision });
    await roadmaps.processOne();
    state = roadmapStateSchema.parse(await (await roadmapRequest(f.owner, f.space.id)).json());
    expect(state.status).toBe('failed');
    expect(state.intake).toEqual(roadmapIntake);
    expect(
      await client.db('auth_test').collection('tasks').countDocuments({ spaceId: f.space.id }),
    ).toBe(1);
    await roadmapRequest(f.owner, f.space.id, '/generate', { expectedRevision: state.revision });
    const claimed = await roadmapRepository.claim();
    expect(claimed).not.toBeNull();
    await client
      .db('auth_test')
      .collection('roadmaps')
      .updateOne({ _id: f.space.id } as never, { $set: { leaseUntil: new Date(0) } });
    await roadmapRepository.claim();
    await roadmapRepository.finish(claimed!, roadmapPlan, 'inception', 'mercury-3');
    state = roadmapStateSchema.parse(await (await roadmapRequest(f.owner, f.space.id)).json());
    expect(state.status).toBe('failed');
  });
});

it('replacing an activated roadmap preserves previous attempts and manual tasks', async () => {
  const f = await preparationFixture();
  let state = roadmapStateSchema.parse(
    await (
      await roadmapRequest(f.owner, f.space.id, '/draft', {
        expectedRevision: 0,
        intake: roadmapIntake,
        plan: roadmapPlan,
      })
    ).json(),
  );
  state = roadmapStateSchema.parse(
    await (
      await roadmapRequest(f.owner, f.space.id, '/activate', { expectedRevision: state.revision })
    ).json(),
  );
  const tasks = client.db('auth_test').collection('tasks');
  const generated = await tasks.findOne({ spaceId: f.space.id, _id: { $ne: f.task.id } } as never);
  expect(generated).not.toBeNull();
  const submitted = await spaceRequest(f.friend, `/${f.space.id}/tasks/${generated!._id}/submit`, {
    version: 1,
    answer: 'An example of batching.',
    idempotencyKey: randomUUID(),
  });
  expect(submitted.status).toBe(201);
  state = roadmapStateSchema.parse(
    await (
      await roadmapRequest(f.owner, f.space.id, '/draft', {
        expectedRevision: state.revision,
        intake: roadmapIntake,
        plan: roadmapPlan,
      })
    ).json(),
  );
  expect(
    (await roadmapRequest(f.owner, f.space.id, '/activate', { expectedRevision: state.revision }))
      .status,
  ).toBe(200);
  expect((await tasks.findOne({ _id: generated!._id }))?.archived).toBe(true);
  expect((await tasks.findOne({ _id: f.task.id } as never))?.archived).toBe(false);
  expect(
    await client.db('auth_test').collection('attempts').countDocuments({ taskId: generated!._id }),
  ).toBe(1);
  expect(
    await client
      .db('auth_test')
      .collection('roadmapVersions')
      .countDocuments({ spaceId: f.space.id }),
  ).toBe(2);
});

it('stores reviewed PDF text and validates its source metadata through the existing authorized material flow', async () => {
  const f = await preparationFixture();
  const material = {
    title: 'React PDF',
    kind: 'pdf',
    text: '[Page 1]\nExplain batching.',
    url: '',
    pdf: { fileName: 'react.pdf', pages: 1 },
  };
  const response = await roadmapRequest(f.owner, f.space.id, '/materials', {
    expectedRevision: 0,
    material,
  });
  expect(response.status).toBe(200);
  const state = roadmapStateSchema.parse(await response.json());
  expect(state.materials[0]?.pdf).toEqual(material.pdf);
  expect(state.materials[0]?.text).toContain('[Page 1]');
  expect(
    (
      await roadmapRequest(f.friend, f.space.id, '/materials', {
        expectedRevision: state.revision,
        material,
      })
    ).status,
  ).toBe(403);
  expect(
    (
      await roadmapRequest(f.owner, f.space.id, '/materials', {
        expectedRevision: state.revision,
        material: { ...material, pdf: undefined },
      })
    ).status,
  ).toBe(400);
});

it('preserves coding task snapshots across edits and enforces creator access and sample limits', async () => {
  const f = await preparationFixture();
  const coding = {
    language: 'javascript',
    starterCode: '// Solve here',
    samples: [{ input: '2 3', output: '5' }],
  };
  const path = `/${f.space.id}/tasks`;
  expect((await spaceRequest(f.friend, path, { ...f.input, coding })).status).toBe(403);
  expect(
    (await spaceRequest(f.owner, path, { ...f.input, coding: { ...coding, samples: [] } })).status,
  ).toBe(400);
  const created = await spaceRequest(f.owner, path, { ...f.input, coding });
  expect(created.status).toBe(201);
  const task = taskSchema.parse(await created.json());
  expect(task.coding).toEqual(coding);
  const base = `${path}/${task.id}`;
  expect(
    (
      await spaceRequest(f.friend, `${base}/submit`, {
        version: 1,
        answer: 'console.log(5);',
        idempotencyKey: crypto.randomUUID(),
      })
    ).status,
  ).toBe(201);
  expect(
    (await spaceRequest(f.owner, `${base}/edit`, { ...f.input, expectedVersion: 1 })).status,
  ).toBe(200);
  const detail = taskDetailSchema.parse(await (await spaceRequest(f.friend, base)).json());
  expect(detail.task.coding).toBeUndefined();
  expect(detail.attempts[0]?.snapshot.coding).toEqual(coding);
  expect(detail.attempts[0]?.answer).toBe('console.log(5);');
});

const executionRequest = (
  cookie: string,
  spaceId: string,
  taskId: string,
  body?: unknown,
  memberId?: string,
) =>
  request(`/api/executions/${spaceId}/${taskId}${memberId ? `?memberId=${memberId}` : ''}`, {
    method: body ? 'POST' : 'GET',
    headers: { ...writeHeaders, Cookie: cookie },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
async function codingFixture() {
  const f = await preparationFixture();
  const task = taskSchema.parse(
    await (
      await spaceRequest(f.owner, `/${f.space.id}/tasks`, {
        ...f.input,
        coding: {
          language: 'javascript',
          starterCode: '',
          samples: [{ input: '2 3', output: '5' }],
        },
      })
    ).json(),
  );
  return { ...f, codingTask: task };
}
it('queues code idempotently, keeps drafts independent and protects results with audited admin access', async () => {
  const f = await codingFixture();
  const input = { version: 1, code: 'console.log(5);', idempotencyKey: randomUUID() };
  const responses = await Promise.all([
    executionRequest(f.friend, f.space.id, f.codingTask.id, input),
    executionRequest(f.friend, f.space.id, f.codingTask.id, input),
  ]);
  expect(responses.map((r) => r.status)).toEqual([202, 202]);
  const [first, second] = await Promise.all(
    responses.map(async (r) => executionSchema.parse(await r.json())),
  );
  expect(first!.id).toBe(second!.id);
  expect(
    (await executionRequest(f.friend, f.space.id, f.codingTask.id, { ...input, code: 'other' }))
      .status,
  ).toBe(409);
  expect((await executionRequest(f.outsider, f.space.id, f.codingTask.id, input)).status).toBe(404);
  expect(
    (await executionRequest(f.owner, f.space.id, f.codingTask.id, undefined, f.friendId)).status,
  ).toBe(403);
  await executions.runOnce();
  const result = executionsResponseSchema.parse(
    await (await executionRequest(f.friend, f.space.id, f.codingTask.id)).json(),
  );
  expect(result.latest?.status).toBe('completed');
  expect(result.latest?.results[0]?.status).toBe('passed');
  expect(
    (await executionRequest(f.admin, f.space.id, f.codingTask.id, undefined, f.friendId)).status,
  ).toBe(200);
  expect(
    await client
      .db('auth_test')
      .collection('adminAudit')
      .countDocuments({ action: 'execution.read' }),
  ).toBeGreaterThan(0);
  expect(
    await client.db('auth_test').collection('drafts').countDocuments({ taskId: f.codingTask.id }),
  ).toBe(0);
  expect(
    await client.db('auth_test').collection('attempts').countDocuments({ taskId: f.codingTask.id }),
  ).toBe(0);
  await spaceRequest(f.owner, `/${f.space.id}/members/${f.friendId}/remove`, {});
  expect((await executionRequest(f.friend, f.space.id, f.codingTask.id)).status).toBe(404);
});
it('enforces coding versions, daily quotas and expired lease fencing without automatic resubmission', async () => {
  const f = await codingFixture();
  const input = { version: 1, code: 'console.log(5);', idempotencyKey: randomUUID() };
  expect((await executionRequest(f.friend, f.space.id, f.task.id, input)).status).toBe(400);
  expect(
    (await executionRequest(f.friend, f.space.id, f.codingTask.id, { ...input, version: 2 }))
      .status,
  ).toBe(409);
  expect((await executionRequest(f.friend, f.space.id, f.codingTask.id, input)).status).toBe(202);
  expect(
    (
      await executionRequest(f.friend, f.space.id, f.codingTask.id, {
        ...input,
        idempotencyKey: randomUUID(),
      })
    ).status,
  ).toBe(409);
  const claimed = (await executionRepository.claim())!;
  await executionRepository.jobs.updateOne(
    { _id: claimed._id },
    { $set: { leaseUntil: new Date(0) } },
  );
  expect(await executionRepository.claim()).toBeNull();
  await executionRepository.finish(claimed, [{ status: 'passed', stdout: '5', stderr: '' }], null);
  expect((await executionRepository.jobs.findOne({ _id: claimed._id }))?.status).toBe('failed');
  expect(
    (
      await executionRequest(f.friend, f.space.id, f.codingTask.id, {
        ...input,
        idempotencyKey: randomUUID(),
      })
    ).status,
  ).toBe(202);
  await executions.runOnce();
  expect(
    (
      await executionRequest(f.friend, f.space.id, f.codingTask.id, {
        ...input,
        idempotencyKey: randomUUID(),
      })
    ).status,
  ).toBe(429);
});
it('does not dispatch queued code after membership is revoked', async () => {
  const f = await codingFixture();
  const input = { version: 1, code: 'console.log(5);', idempotencyKey: randomUUID() };
  expect((await executionRequest(f.friend, f.space.id, f.codingTask.id, input)).status).toBe(202);
  await spaceRequest(f.owner, `/${f.space.id}/members/${f.friendId}/remove`, {});
  const spy = vi.spyOn(testRunner, 'run');
  spy.mockClear();
  await executions.runOnce();
  expect(spy).not.toHaveBeenCalled();
  expect((await executionRepository.jobs.findOne({ taskId: f.codingTask.id }))?.status).toBe(
    'failed',
  );
});

it('turns runner output-limit failures into actionable errors without exposing provider details', async () => {
  const f = await codingFixture();
  const input = { version: 1, code: 'console.log(5);', idempotencyKey: randomUUID() };
  expect((await executionRequest(f.friend, f.space.id, f.codingTask.id, input)).status).toBe(202);
  vi.mocked(testRunner.run).mockRejectedValueOnce(new Error('RUNNER_OUTPUT_LIMIT'));
  await executions.runOnce();
  const result = executionsResponseSchema.parse(
    await (await executionRequest(f.friend, f.space.id, f.codingTask.id)).json(),
  );
  expect(result.latest?.status).toBe('failed');
  expect(result.latest?.error).toContain('Reduce printed output');
  const disabled = new ExecutionsService(
    executionRepository,
    null,
    { user: 2, global: 10 },
    createLogger('silent'),
  );
  const auth = await service.authenticate(f.friend.replace('session=', ''));
  expect((await disabled.latest(auth, 'test', f.space.id, f.codingTask.id)).enabled).toBe(false);
  expect(() =>
    disabled.enqueue(auth, 'test', f.space.id, f.codingTask.id, {
      ...input,
      idempotencyKey: randomUUID(),
    }),
  ).toThrow('not configured');
});
