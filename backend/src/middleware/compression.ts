import { compress } from 'hono/compress';
import type { MiddlewareHandler } from 'hono';

const encode = compress({ threshold: 1024, contentTypeFilter: /^application\/json/ });
export const apiCompression: MiddlewareHandler = async (c, next) => {
  await next();
  // OAuth and invitation responses can contain secrets. Do not mix them with compression.
  if (
    /\/auth(?:\/|$)|\/invitations(?:\/|$)/.test(c.req.path) ||
    c.res.headers.has('Set-Cookie') ||
    c.res.headers.has('Content-Encoding') ||
    !c.res.headers.get('Content-Type')?.startsWith('application/json') ||
    !c.res.body ||
    c.req.method === 'HEAD'
  )
    return;
  // Hono's threshold uses Content-Length. JSON responses do not always set it.
  // Buffer only finite application JSON; streaming/media never pass this filter.
  const bytes = await c.res.arrayBuffer();
  c.res = new Response(bytes, c.res);
  c.res.headers.set('Content-Length', String(bytes.byteLength));
  await encode(c, async () => {});
};
