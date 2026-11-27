import type { ContentfulStatusCode } from 'hono/utils/http-status';

export class AppError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly status: ContentfulStatusCode = 400,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export function assertAuthenticated<T>(value: T | null | undefined): asserts value is T {
  if (!value) throw new AppError('SESSION_EXPIRED', 'Please sign in to continue.', 401);
}
