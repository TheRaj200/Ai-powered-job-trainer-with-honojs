import { AppError } from '../../lib/errors.js';
import type { UserDocument } from '../auth/auth.model.js';
import type { SpaceDocument, MembershipDocument } from './spaces.model.js';
export function canManage(user: UserDocument, space: SpaceDocument) {
  return user.role === 'admin' || space.ownerId === user._id;
}
export function requireSpaceAccess(
  user: UserDocument,
  space: SpaceDocument,
  membership: MembershipDocument | null,
  manage = false,
) {
  if (!canManage(user, space) && (space.mode === 'personal' || membership?.state !== 'active'))
    throw new AppError('NOT_FOUND', 'Space not found.', 404);
  if (manage && !canManage(user, space))
    throw new AppError(
      'FORBIDDEN',
      'Only the creator or a platform admin can manage this space.',
      403,
    );
}
export function requireWritable(space: SpaceDocument) {
  if (space.archived)
    throw new AppError('SPACE_ARCHIVED', 'Reactivate this space before making changes.', 409);
}
