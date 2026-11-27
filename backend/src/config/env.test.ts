import { describe, expect, it } from 'vitest';
import { readEnv } from './env.js';
describe('configuration validation', () => {
  it('requires HTTPS and both providers in production', () => {
    expect(() =>
      readEnv({ NODE_ENV: 'production', MONGODB_URI: 'mongodb://localhost/test' }),
    ).toThrow('HTTPS');
    expect(() =>
      readEnv({
        NODE_ENV: 'production',
        APP_ORIGIN: 'https://example.com',
        MONGODB_URI: 'mongodb://localhost/test',
      }),
    ).toThrow('client ID');
  });
  it('allows unconfigured providers in development but never partial credentials', () => {
    expect(readEnv({ MONGODB_URI: 'mongodb://localhost/test' }).GOOGLE_CLIENT_ID).toBeUndefined();
    expect(() =>
      readEnv({ MONGODB_URI: 'mongodb://localhost/test', GOOGLE_CLIENT_ID: 'test' }),
    ).toThrow('both client ID');
  });
});
