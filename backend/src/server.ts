import { roadmapPlanSchema } from '@interview-trainer/contracts';
import { createCodeRunner } from './integrations/judge0.js';
import { ExecutionsRepository } from './modules/executions/executions.repository.js';
import { ExecutionsService } from './modules/executions/executions.service.js';
import { createStructuredProvider } from './integrations/ai/provider.js';
import { RoadmapsRepository } from './modules/roadmaps/roadmaps.repository.js';
import { RoadmapsService } from './modules/roadmaps/roadmaps.service.js';
import { serve } from '@hono/node-server';
import { readEnv } from './config/env.js';
import { createMongoClient } from './db/connection.js';
import { createLogger } from './lib/logger.js';
import { AuthRepository } from './modules/auth/auth.repository.js';
import { AuthService } from './modules/auth/auth.service.js';
import { createProviders } from './integrations/passport/providers.js';
import { createApp } from './app.js';
import { AdminRepository } from './modules/admin/admin.repository.js';
import { AdminService } from './modules/admin/admin.service.js';
import { SpacesRepository } from './modules/spaces/spaces.repository.js';
import { SpacesService } from './modules/spaces/spaces.service.js';
import { ReviewsRepository } from './modules/reviews/reviews.repository.js';
import { ReviewsService } from './modules/reviews/reviews.service.js';
import { createReviewProvider } from './integrations/ai/provider.js';

const env = readEnv();
const logger = createLogger(env.LOG_LEVEL);
const client = createMongoClient(env);
const providers = createProviders(env);
try {
  await client.connect();
  const repository = new AuthRepository(client, client.db(env.MONGODB_DB));
  await repository.ensureIndexes();
  const adminRepository = new AdminRepository(client, client.db(env.MONGODB_DB));
  await adminRepository.ensureIndexes();
  const aiProvider = createReviewProvider(env);
  const spacesRepository = new SpacesRepository(client, client.db(env.MONGODB_DB), !!aiProvider);
  await spacesRepository.ensureIndexes();
  const reviewRepository = new ReviewsRepository(client, client.db(env.MONGODB_DB));
  await reviewRepository.ensureIndexes();
  const reviews = new ReviewsService(reviewRepository, aiProvider, env);
  const roadmapRepository = new RoadmapsRepository(client, client.db(env.MONGODB_DB));
  await roadmapRepository.ensureIndexes();
  const roadmaps = new RoadmapsService(
    roadmapRepository,
    createStructuredProvider(env, roadmapPlanSchema, 'preparation_roadmap'),
    logger,
  );
  const executionRepository = new ExecutionsRepository(client, client.db(env.MONGODB_DB));
  await executionRepository.ensureIndexes();
  const executions = new ExecutionsService(
    executionRepository,
    createCodeRunner(env),
    { user: env.CODE_RUNS_PER_USER, global: env.CODE_RUNS_GLOBAL },
    logger,
  );
  const app = createApp(
    env,
    new AuthService(repository, env.APP_ORIGIN),
    providers.gateway,
    logger,
    new AdminService(adminRepository),
    new SpacesService(spacesRepository),
    reviews,
    roadmaps,
    executions,
  );
  const stopRoadmaps = roadmaps.start(() =>
    logger.warn('Roadmap worker cycle failed; queued work remains durable.'),
  );
  const stopExecutions = executions.start(() => logger.warn('Execution worker cycle failed.'));
  const stopReviews = reviews.start(() =>
    logger.warn('Review worker cycle failed; durable jobs will be retried.'),
  );
  const server = serve({ fetch: app.fetch, hostname: '0.0.0.0', port: env.PORT }, () =>
    logger.info({ port: env.PORT }, 'API listening'),
  );
  let stopping = false;
  const stop = (exitCode = 0) => {
    if (stopping) return;
    stopping = true;
    logger.info('Shutting down');
    const deadline = setTimeout(() => process.exit(1), 10_000);
    deadline.unref();
    server.close(() => {
      providers.close();
      void Promise.all([stopReviews(), stopRoadmaps(), stopExecutions()])
        .then(() => client.close())
        .then(
          () => {
            clearTimeout(deadline);
            process.exitCode = exitCode;
          },
          () => process.exit(1),
        );
    });
  };
  process.on('SIGTERM', () => stop());
  process.on('SIGINT', () => stop());
  process.on('unhandledRejection', () => {
    logger.fatal('Unhandled rejection; shutting down');
    stop(1);
  });
  process.on('uncaughtException', () => {
    logger.fatal('Uncaught exception; shutting down');
    stop(1);
  });
} catch {
  providers.close();
  await client.close();
  logger.fatal('Startup failed. Check MongoDB connectivity and configuration.');
  process.exitCode = 1;
}
