import type { Provider, Role } from '@interview-trainer/contracts';

export interface UserDocument {
  _id: string;
  name: string;
  avatarUrl: string | null;
  onboardingCompleted: boolean;
  status: 'active' | 'disabled' | 'deleted';
  role?: Role;
  lastLoginAt?: Date;
  preparationRevision?: number;
  createdAt: Date;
}
export interface ProviderIdentity {
  provider: Provider;
  providerId: string;
  name: string;
  avatarUrl: string | null;
  email: string | null;
  emailVerified: boolean;
}
export interface IdentityDocument extends ProviderIdentity {
  _id: string;
  userId: string;
  createdAt: Date;
}
export interface SessionDocument {
  _id: string;
  userId: string;
  createdAt: Date;
  expiresAt: Date;
}
export interface OAuthTransaction {
  _id: string;
  bindingHash: string;
  provider: Provider;
  intent: 'login' | 'link';
  userId: string | null;
  sessionHash: string | null;
  returnTo: string;
  expiresAt: Date;
}
export interface RateBucket {
  _id: string;
  count: number;
  expiresAt: Date;
}
