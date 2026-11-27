import type { Feedback, ReviewSource } from '@interview-trainer/contracts';
export interface ReferenceDocument {
  _id: string;
  spaceId: string;
  title: string;
  text: string;
  createdAt: Date;
  createdBy: string;
}
export interface ReviewResult {
  feedback: Feedback;
  sources: ReviewSource[];
  promptVersion: string;
  completedAt: Date;
}
export interface UsageDocument {
  _id: string;
  count: number;
  expiresAt: Date;
}
