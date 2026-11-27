import type { SampleResult } from '@interview-trainer/contracts';
import type { SpaceActor } from '../spaces/spaces.model.js';
export interface ExecutionDocument {
  _id: string;
  spaceId: string;
  taskId: string;
  userId: string;
  actor: SpaceActor;
  version: number;
  code: string;
  samples: { input: string; output: string }[];
  idempotencyKey: string;
  hash: string;
  status: 'queued' | 'processing' | 'completed' | 'failed';
  results: SampleResult[];
  error: string | null;
  createdAt: Date;
  expiresAt: Date;
  leaseUntil?: Date;
  leaseToken?: string;
}
