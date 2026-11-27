import { MongoClient } from 'mongodb';
import type { Env } from '../config/env.js';
export function createMongoClient(env: Env) {
  return new MongoClient(env.MONGODB_URI, {
    maxPoolSize: 10,
    minPoolSize: 0,
    serverSelectionTimeoutMS: 5000,
  });
}
