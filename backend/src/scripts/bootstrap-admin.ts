import { createLogger } from '../lib/logger.js';
import { readEnv } from '../config/env.js';
import { createMongoClient } from '../db/connection.js';
import { AdminRepository } from '../modules/admin/admin.repository.js';
import { validToken } from '../lib/crypto.js';
import { AppError } from '../lib/errors.js';

const userId = process.argv[2];
if (!validToken(userId))
  throw new Error('Usage: npm run admin:bootstrap -w backend -- <existing-user-id>');
const env = readEnv();
const logger = createLogger(env.LOG_LEVEL);
const client = createMongoClient(env);
try {
  await client.connect();
  const repository = new AdminRepository(client, client.db(env.MONGODB_DB));
  await repository.ensureIndexes();
  await repository.bootstrap(userId);
  logger.info('Initial administrator assigned. Sign in again to access /admin.');
} catch (error) {
  logger.error(
    error instanceof AppError
      ? `${error.code}: ${error.message}`
      : 'Bootstrap failed. Check database connectivity/configuration.',
  );
  process.exitCode = 1;
} finally {
  await client.close();
}
