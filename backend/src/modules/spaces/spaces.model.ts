import type { CreateSpace, CreateMilestone, CreateTask } from '@interview-trainer/contracts';
import type { ReviewResult } from '../reviews/reviews.model.js';
export type ReviewStatus = 'unavailable' | 'queued' | 'processing' | 'completed' | 'failed';
export interface SpaceDocument extends CreateSpace {
  _id: string;
  ownerId: string;
  archived: boolean;
  createdAt: Date;
  revision: number;
}
export interface MembershipDocument {
  _id: string;
  spaceId: string;
  userId: string;
  state: 'active' | 'removed' | 'left';
  joinedAt: Date;
  removedAt?: Date;
}
export interface MilestoneDocument extends CreateMilestone {
  _id: string;
  spaceId: string;
}
export interface TaskDocument {
  _id: string;
  spaceId: string;
  version: number;
  archived: boolean;
  createdAt: Date;
}
export interface TaskVersionDocument extends CreateTask {
  provenance?: {
    origin: 'material' | 'ai';
    reason: string;
    sources: { id: string; title: string; url: string }[];
  };
  _id: string;
  taskId: string;
  spaceId: string;
  version: number;
  createdAt: Date;
  actorId: string;
}
export interface DraftDocument {
  _id: string;
  spaceId: string;
  taskId: string;
  userId: string;
  version: number;
  revision: number;
  answer: string;
  updatedAt: Date;
}
export interface AttemptDocument {
  _id: string;
  spaceId: string;
  spaceTitle: string;
  taskId: string;
  userId: string;
  version: number;
  answer: string;
  snapshot: CreateTask;
  idempotencyKey: string;
  payloadHash: string;
  createdAt: Date;
  reviewStatus: ReviewStatus;
  review?: ReviewResult;
}
export interface ReviewJobDocument {
  _id: string;
  attemptId: string;
  userId: string;
  status: ReviewStatus;
  reason: string | null;
  createdAt: Date;
  runs?: number;
  nextRunAt?: Date;
  leaseUntil?: Date;
  leaseToken?: string;
  provider?: string;
  model?: string;
}
export interface InvitationDocument {
  _id: string;
  spaceId: string;
  tokenHash: string;
  createdAt: Date;
  expiresAt: Date;
  revoked: boolean;
}
export interface SpaceActor {
  userId: string;
  sessionHash: string;
  requestId: string;
}
