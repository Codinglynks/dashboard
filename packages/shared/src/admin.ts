import { z } from 'zod';
import { providerSchema, roleSchema, type Provider, type Role } from './auth';
import type { OnboardingStatus } from './onboarding';

export const inviteSchema = z.object({
  role: roleSchema.default('user'),
  note: z.string().trim().max(120).optional(),
  ttlHours: z.number().int().min(1).max(168).default(72),
});

export const roleChangeSchema = z.object({ role: roleSchema });

export const logQuerySchema = z.object({
  category: z.enum(['auth', 'sync', 'server', 'admin']).optional(),
  level: z.enum(['info', 'warn', 'error']).optional(),
  event: z.string().max(64).optional(),
  method: providerSchema.or(z.literal('bootstrap')).or(z.literal('invitation')).optional(),
  userId: z.string().max(64).optional(),
  from: z.string().datetime({ offset: true }).optional(),
  to: z.string().datetime({ offset: true }).optional(),
  before: z.coerce.number().int().positive().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});

export interface AdminIdentity {
  id: string;
  provider: Provider;
  label: string | null;
  createdAt: string;
}

export interface AdminUser {
  id: string;
  displayName: string;
  role: Role;
  active: boolean;
  createdAt: string;
  identities: AdminIdentity[];
  /** État de l'assistant de première connexion (`idle` = jamais proposé). */
  onboardingStatus: OnboardingStatus;
  /** Dernière requête authentifiée (précise à la minute) ; null si jamais connecté depuis le suivi. */
  lastSeenAt: string | null;
  /** Acceptation de la politique de confidentialité : date et version (`PRIVACY_POLICY_VERSION`). */
  privacyAcceptedAt: string | null;
  privacyVersion: string | null;
}

export interface AdminInvitation {
  id: string;
  kind: 'invite' | 'reset';
  role: Role;
  note: string | null;
  targetUserName: string | null;
  createdAt: string;
  expiresAt: string;
}

export interface LogEntryDto {
  id: number;
  createdAt: string;
  level: 'info' | 'warn' | 'error';
  category: 'auth' | 'sync' | 'server' | 'admin';
  event: string;
  userId: string | null;
  userName: string | null;
  method: string | null;
  ip: string | null;
  detail: unknown;
}

export interface AuditEntryDto {
  id: number;
  createdAt: string;
  actorId: string | null;
  actorName: string | null;
  action: string;
  targetUserId: string | null;
  targetUserName: string | null;
  detail: unknown;
  ip: string | null;
}

export interface SyncStatusDto {
  userId: string;
  userName: string;
  kind: 'ecoledirecte' | 'gmail';
  lastSyncAt: string | null;
  lastStatus: 'ok' | 'error' | null;
  lastError: string | null;
}

export interface LinkResponse {
  url: string;
  expiresAt: string;
}
