import { describe, expect, it } from 'vitest';
import { Hono } from 'hono';
import { gunzipSync } from 'node:zlib';
import { apiCompression } from './compression.js';
describe('API response compression', () => {
  const app = new Hono();
  app.use('*', apiCompression);
  app.get('/api/data', (c) => {
    c.header('Vary', 'Origin');
    c.header('Cache-Control', 'no-store');
    return c.json({ text: 'practice '.repeat(1000) });
  });
  app.get('/api/small', (c) => c.json({ ok: true }));
  app.get('/api/auth/state', (c) => c.json({ secret: 'x'.repeat(2000) }));
  app.get('/api/spaces/id/invitations', (c) => c.json({ token: 'x'.repeat(2000) }));
  it('negotiates gzip, preserves headers and round-trips JSON with reduced bytes', async () => {
    const r = await app.request('/api/data', { headers: { 'Accept-Encoding': 'gzip' } });
    expect(r.headers.get('Content-Encoding')).toBe('gzip');
    expect(r.headers.get('Vary')).toBe('Origin, Accept-Encoding');
    expect(r.headers.get('Cache-Control')).toBe('no-store');
    const bytes = Buffer.from(await r.arrayBuffer());
    expect(bytes.length).toBeLessThan(1000);
    expect(JSON.parse(gunzipSync(bytes).toString())).toEqual({ text: 'practice '.repeat(1000) });
  });
  it('respects q=0 and leaves small or secret-bearing responses uncompressed', async () => {
    for (const path of ['/api/small', '/api/auth/state', '/api/spaces/id/invitations']) {
      const r = await app.request(path, { headers: { 'Accept-Encoding': 'gzip' } });
      expect(r.headers.get('Content-Encoding')).toBeNull();
      expect(await r.json()).toBeTruthy();
    }
    const r = await app.request('/api/data', {
      headers: { 'Accept-Encoding': 'gzip;q=0, deflate;q=0' },
    });
    expect(r.headers.get('Content-Encoding')).toBeNull();
  });
});
