import {
  adminUsersSchema,
  adminUserDetailSchema,
  auditPageSchema,
  type AdminUpdate,
} from '@interview-trainer/contracts';
import { api } from '../../lib/api';
export const getUsers = async (page: number) =>
  adminUsersSchema.parse(await api(`/admin/users?page=${page}`));
export const getUser = async (id: string) =>
  adminUserDetailSchema.parse(await api(`/admin/users/${encodeURIComponent(id)}`));
export const getAudit = async (page: number) =>
  auditPageSchema.parse(await api(`/admin/audit?page=${page}`));
export const updateUser = (id: string, input: AdminUpdate) =>
  api(`/admin/users/${encodeURIComponent(id)}/update`, {
    method: 'POST',
    body: JSON.stringify(input),
  });
export const userAction = (id: string, action: 'delete' | 'revoke-sessions', reason: string) =>
  api(`/admin/users/${encodeURIComponent(id)}/${action}`, {
    method: 'POST',
    body: JSON.stringify({ reason }),
  });
