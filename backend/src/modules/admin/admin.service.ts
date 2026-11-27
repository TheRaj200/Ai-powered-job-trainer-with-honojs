import type { AdminUpdate } from '@interview-trainer/contracts';
import type { AuthContext } from '../auth/auth.service.js';
import type { AdminRepository } from './admin.repository.js';
import { AppError } from '../../lib/errors.js';

export class AdminService {
  constructor(private readonly repository: AdminRepository) {}
  private actor(auth: AuthContext | null, requestId: string) {
    if (!auth) throw new AppError('SESSION_EXPIRED', 'Please sign in to continue.', 401);
    if (auth.user.role !== 'admin' || auth.user.status !== 'active')
      throw new AppError('FORBIDDEN', 'Administrator access is required.', 403);
    return { userId: auth.user._id, sessionHash: auth.session._id, requestId };
  }
  list(auth: AuthContext | null, requestId: string, page: number, limit: number) {
    return this.repository.list(this.actor(auth, requestId), page, limit);
  }
  detail(auth: AuthContext | null, requestId: string, id: string) {
    return this.repository.detail(this.actor(auth, requestId), id);
  }
  update(auth: AuthContext | null, requestId: string, id: string, input: AdminUpdate) {
    const { reason, ...patch } = input;
    return this.repository.change(this.actor(auth, requestId), id, 'update', reason, patch);
  }
  remove(auth: AuthContext | null, requestId: string, id: string, reason: string) {
    return this.repository.change(this.actor(auth, requestId), id, 'delete', reason);
  }
  revoke(auth: AuthContext | null, requestId: string, id: string, reason: string) {
    return this.repository.change(this.actor(auth, requestId), id, 'revoke', reason);
  }
  history(auth: AuthContext | null, requestId: string, page: number, limit: number) {
    return this.repository.history(this.actor(auth, requestId), page, limit);
  }
}
