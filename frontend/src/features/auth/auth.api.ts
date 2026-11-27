import {
  authRedirectSchema,
  sessionResponseSchema,
  type Provider,
} from '@interview-trainer/contracts';
import { z } from 'zod';
import { api } from '../../lib/api';

export const getSession = async () => sessionResponseSchema.parse(await api('/auth/me'));
export const getProviders = async () =>
  z.object({ google: z.boolean(), github: z.boolean() }).parse(await api('/auth/providers'));
export async function startAuth(provider: Provider, link = false) {
  const returnTo = new URLSearchParams(window.location.search).get('returnTo') ?? '/dashboard';
  const result = authRedirectSchema.parse(
    await api(`/auth/${provider}/${link ? 'link' : 'start'}`, {
      method: 'POST',
      body: JSON.stringify(link ? {} : { returnTo }),
    }),
  );
  window.location.assign(result.url);
}
export const logout = () => api('/auth/logout', { method: 'POST' });
export const completeOnboarding = (name: string) =>
  api('/auth/onboarding', { method: 'POST', body: JSON.stringify({ name }) });
