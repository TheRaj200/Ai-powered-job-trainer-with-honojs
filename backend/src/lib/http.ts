import type { HonoRequest } from 'hono';
import { AppError } from './errors.js';

export async function readJson(request: HonoRequest): Promise<unknown> {
  if (!request.header('content-type')?.toLowerCase().startsWith('application/json')) {
    throw new AppError('UNSUPPORTED_MEDIA_TYPE', 'Use application/json for this request.', 415);
  }
  try {
    return await request.json();
  } catch {
    throw new AppError('INVALID_JSON', 'Request body must be valid JSON.', 400);
  }
}
