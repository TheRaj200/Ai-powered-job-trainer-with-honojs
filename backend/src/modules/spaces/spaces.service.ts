import type {
  CreateSpace,
  CreateMilestone,
  CreateTask,
  EditTask,
  SaveDraft,
  SubmitAnswer,
} from '@interview-trainer/contracts';
import type { AuthContext } from '../auth/auth.service.js';
import type { SpacesRepository } from './spaces.repository.js';
import { AppError } from '../../lib/errors.js';
export class SpacesService {
  constructor(private repository: SpacesRepository) {}
  limitWrites(auth: AuthContext | null, r: string) {
    return this.repository.limitWrites(this.actor(auth, r).userId);
  }
  private actor(auth: AuthContext | null, requestId: string) {
    if (!auth) throw new AppError('SESSION_EXPIRED', 'Please sign in to continue.', 401);
    return { userId: auth.user._id, sessionHash: auth.session._id, requestId };
  }
  create(auth: AuthContext | null, requestId: string, input: CreateSpace) {
    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: input.timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    if (input.targetDate < today)
      throw new AppError('INVALID_TARGET_DATE', 'Choose today or a future target date.', 400);
    return this.repository.create(this.actor(auth, requestId), input);
  }
  list(auth: AuthContext | null, r: string, page: number, limit: number, all: boolean) {
    return this.repository.list(this.actor(auth, r), page, limit, all);
  }
  detail(auth: AuthContext | null, r: string, id: string) {
    return this.repository.detail(this.actor(auth, r), id);
  }
  archive(auth: AuthContext | null, r: string, id: string, archived: boolean) {
    return this.repository.archiveSpace(this.actor(auth, r), id, archived);
  }
  milestone(auth: AuthContext | null, r: string, id: string, input: CreateMilestone) {
    return this.repository.addMilestone(this.actor(auth, r), id, input);
  }
  task(
    auth: AuthContext | null,
    r: string,
    id: string,
    input: CreateTask | EditTask,
    taskId?: string,
  ) {
    return this.repository.saveTask(this.actor(auth, r), id, input, taskId);
  }
  archiveTask(
    auth: AuthContext | null,
    r: string,
    id: string,
    taskId: string,
    archived: boolean,
    version: number,
  ) {
    return this.repository.archiveTask(this.actor(auth, r), id, taskId, archived, version);
  }
  taskDetail(
    auth: AuthContext | null,
    r: string,
    id: string,
    taskId: string,
    memberId?: string,
    page = 1,
  ) {
    return this.repository.taskDetail(this.actor(auth, r), id, taskId, memberId, page);
  }
  draft(auth: AuthContext | null, r: string, id: string, taskId: string, input: SaveDraft) {
    return this.repository.saveDraft(this.actor(auth, r), id, taskId, input);
  }
  submit(auth: AuthContext | null, r: string, id: string, taskId: string, input: SubmitAnswer) {
    return this.repository.submit(this.actor(auth, r), id, taskId, input);
  }
  progress(auth: AuthContext | null, r: string, id: string) {
    return this.repository.progress(this.actor(auth, r), id);
  }
  invite(auth: AuthContext | null, r: string, id: string) {
    return this.repository.createInvite(this.actor(auth, r), id);
  }
  invitations(auth: AuthContext | null, r: string, id: string) {
    return this.repository.invitations(this.actor(auth, r), id);
  }
  revokeInvite(auth: AuthContext | null, r: string, id: string, inviteId: string) {
    return this.repository.revokeInvite(this.actor(auth, r), id, inviteId);
  }
  preview(auth: AuthContext | null, r: string, code: string) {
    return this.repository.preview(this.actor(auth, r), code);
  }
  join(auth: AuthContext | null, r: string, code: string) {
    return this.repository.join(this.actor(auth, r), code);
  }
  remove(auth: AuthContext | null, r: string, id: string, target: string) {
    return this.repository.removeMember(this.actor(auth, r), id, target);
  }
  leave(auth: AuthContext | null, r: string, id: string) {
    const actor = this.actor(auth, r);
    return this.repository.removeMember(actor, id, actor.userId, true);
  }
  history(auth: AuthContext | null, r: string, page: number, limit: number) {
    return this.repository.history(this.actor(auth, r), page, limit);
  }
}
