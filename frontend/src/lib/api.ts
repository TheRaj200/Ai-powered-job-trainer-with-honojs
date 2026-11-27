import { apiErrorSchema } from '@interview-trainer/contracts';

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly code: string,
    public readonly status: number,
    public readonly requestId?: string,
    public readonly fields: { path: string; message: string }[] = [],
  ) {
    super(message);
  }
}
export async function api(path: string, init: RequestInit = {}): Promise<unknown> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      credentials: 'same-origin',
      signal: init.signal
        ? AbortSignal.any([init.signal, AbortSignal.timeout(20_000)])
        : AbortSignal.timeout(20_000),
      headers: {
        'Content-Type': 'application/json',
        'X-Requested-With': 'interview-trainer',
        ...init.headers,
      },
    });
  } catch {
    throw new ApiError(
      'Cannot reach the server. Check your connection and try again.',
      'NETWORK_ERROR',
      0,
    );
  }
  if (response.status === 204) return undefined;
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    throw new ApiError(
      'The server returned an unexpected response. Please try again.',
      'INVALID_RESPONSE',
      response.status,
    );
  }
  if (!response.ok) {
    if (response.status === 401 && path !== '/auth/me')
      window.dispatchEvent(new Event('session-expired'));
    const parsed = apiErrorSchema.safeParse(data);
    if (parsed.success)
      throw new ApiError(
        parsed.data.error.fields?.length
          ? [...new Set(parsed.data.error.fields.map((field) => field.message))].join(' ')
          : parsed.data.error.message,
        parsed.data.error.code,
        response.status,
        parsed.data.error.requestId,
        parsed.data.error.fields,
      );
    throw new ApiError('The request could not be completed.', 'REQUEST_FAILED', response.status);
  }
  return data;
}
