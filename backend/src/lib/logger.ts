import pino from 'pino';
export function createLogger(level = 'info') {
  return pino({
    level,
    redact: {
      paths: [
        'req.headers.authorization',
        'req.headers.cookie',
        'res.headers["set-cookie"]',
        'token',
        'accessToken',
        'refreshToken',
        'clientSecret',
        'password',
        'apiKey',
        'authorization',
        'cookie',
      ],
      censor: '[REDACTED]',
    },
  });
}
