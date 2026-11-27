export interface AuditDocument {
  _id: string;
  actorId: string;
  action: string;
  targetId: string | null;
  requestId: string;
  createdAt: Date;
  reason: string | null;
  before: Record<string, unknown> | null;
  after: Record<string, unknown> | null;
}
export interface AdminActor {
  userId: string;
  sessionHash: string;
  requestId: string;
}
export interface PolicyLock {
  _id: string;
  version: number;
}
