import type { Context } from 'hono';
import type { RequestEnv } from '../../middleware/authentication.js';
import { getCookie, setCookie, deleteCookie } from 'hono/cookie';
import { authStartSchema, onboardingSchema, providerSchema } from '@interview-trainer/contracts';
import type { Env } from '../../config/env.js';
import { AppError, assertAuthenticated } from '../../lib/errors.js';
import { validToken } from '../../lib/crypto.js';
import { readJson } from '../../lib/http.js';
import type { OAuthGateway } from '../../integrations/passport/passport.adapter.js';
import { AuthService, OAUTH_SECONDS, SESSION_SECONDS } from './auth.service.js';

export function authController(env: Env, service: AuthService, gateway: OAuthGateway) {
  const secure = env.APP_ORIGIN.startsWith('https://');
  const cookieName = secure ? '__Host-session' : 'session';
  const bindingName = (state: string) => `${secure ? '__Host-' : ''}oauth-${state}`;
  const cookieOptions = { httpOnly: true, secure, sameSite: 'Lax' as const, path: '/' };
  const providers = (c: Context<RequestEnv>) =>
    c.json({ google: gateway.enabled('google'), github: gateway.enabled('github') });
  const me = async (c: Context<RequestEnv>) => {
    const auth = c.get('auth');
    assertAuthenticated(auth);
    return c.json({
      user: await service.publicUser(auth.user),
      expiresAt: auth.session.expiresAt.toISOString(),
    });
  };
  const start = async (c: Context<RequestEnv>) => {
    const provider = providerSchema.parse(c.req.param('provider'));
    if (!gateway.enabled(provider))
      throw new AppError(
        'PROVIDER_UNAVAILABLE',
        'This sign-in provider is not configured yet.',
        503,
      );
    const body = authStartSchema.parse(await readJson(c.req));
    const transaction = await service.begin(provider, body.returnTo, c.get('auth'), false);
    const result = await gateway.run(provider, `${env.APP_ORIGIN}/api/auth/${provider}/start`, {
      state: transaction.state,
    });
    if (result.kind !== 'redirect')
      throw new AppError('PROVIDER_ERROR', 'Could not start sign-in.', 502);
    setCookie(c, bindingName(transaction.state), transaction.binding, {
      ...cookieOptions,
      maxAge: OAUTH_SECONDS,
    });
    return c.json({ url: result.url });
  };
  const link = async (c: Context<RequestEnv>) => {
    const provider = providerSchema.parse(c.req.param('provider'));
    if (!gateway.enabled(provider))
      throw new AppError('PROVIDER_UNAVAILABLE', 'This provider is not configured yet.', 503);
    const transaction = await service.begin(provider, '/account', c.get('auth'), true);
    const result = await gateway.run(provider, `${env.APP_ORIGIN}/api/auth/${provider}/start`, {
      state: transaction.state,
    });
    if (result.kind !== 'redirect')
      throw new AppError('PROVIDER_ERROR', 'Could not start account linking.', 502);
    setCookie(c, bindingName(transaction.state), transaction.binding, {
      ...cookieOptions,
      maxAge: OAUTH_SECONDS,
    });
    return c.json({ url: result.url });
  };
  const callback = async (c: Context<RequestEnv>) => {
    const provider = providerSchema.parse(c.req.param('provider'));
    const state = c.req.query('state');
    // Duplicate OAuth parameters are ambiguous and must never reach the strategy.
    const params = new URL(c.req.url).searchParams;
    if (['state', 'code', 'error'].some((key) => params.getAll(key).length > 1))
      throw new AppError('INVALID_OAUTH_STATE', 'Invalid login callback.', 400);
    const binding = validToken(state) ? getCookie(c, bindingName(state)) : undefined;
    if (validToken(state)) deleteCookie(c, bindingName(state), cookieOptions);
    const transaction = await service.consume(provider, state, binding, c.get('auth'));
    if (params.has('error'))
      throw new AppError('AUTH_DENIED', 'Sign-in was cancelled or denied.', 401);
    if (!params.get('code') || params.get('code')!.length > 4096)
      throw new AppError('INVALID_OAUTH_CALLBACK', 'Invalid login callback.', 400);
    const result = await gateway.run(provider, c.req.url);
    if (result.kind !== 'identity')
      throw new AppError('AUTH_FAILED', 'Sign-in could not be completed.', 401);
    if (transaction.intent === 'link') {
      await service.linkIdentity(result.identity, transaction.userId!, transaction.sessionHash!);
      return c.redirect(`${env.APP_ORIGIN}/account?linked=${provider}`, 303);
    }
    const signedIn = await service.signIn(result.identity, c.get('auth'));
    setCookie(c, cookieName, signedIn.token, {
      ...cookieOptions,
      maxAge: SESSION_SECONDS,
      expires: signedIn.expiresAt,
    });
    const destination = signedIn.user.onboardingCompleted
      ? transaction.returnTo
      : `/onboarding?returnTo=${encodeURIComponent(transaction.returnTo)}`;
    return c.redirect(`${env.APP_ORIGIN}${destination}`, 303);
  };
  const logout = async (c: Context<RequestEnv>) => {
    const auth = c.get('auth');
    await service.logout(auth);
    deleteCookie(c, cookieName, cookieOptions);
    return c.body(null, 204);
  };
  const onboarding = async (c: Context<RequestEnv>) => {
    const auth = c.get('auth');
    assertAuthenticated(auth);
    const body = onboardingSchema.parse(await readJson(c.req));
    await service.completeOnboarding(auth, body.name);
    return c.body(null, 204);
  };
  return { providers, me, start, link, callback, logout, onboarding };
}
