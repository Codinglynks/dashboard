import { z } from 'zod';
import type { HomePage, OnboardingState } from './onboarding';

export const roleSchema = z.enum(['admin', 'user']);
export type Role = z.infer<typeof roleSchema>;

export const providerSchema = z.enum(['google', 'ecoledirecte', 'password']);
export type Provider = z.infer<typeof providerSchema>;

/** Nom d'utilisateur : minuscules, chiffres, `.`, `_`, `-`. */
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Au moins 3 caractères')
  .max(32, 'Au plus 32 caractères')
  .regex(/^[a-z0-9._-]+$/, 'Lettres minuscules, chiffres, « . », « _ » et « - » uniquement');

export const PASSWORD_MIN_LENGTH = 12;

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Au moins ${PASSWORD_MIN_LENGTH} caractères`)
  .max(256, 'Au plus 256 caractères');

export const displayNameSchema = z.string().trim().min(1, 'Requis').max(60);

export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Code à 6 chiffres');

export const loginSchema = z.object({
  username: z.string().trim().toLowerCase().min(1).max(64),
  password: z.string().min(1).max(256),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const totpLoginSchema = z.object({
  challengeId: z.string().min(10).max(200),
  code: totpCodeSchema,
});

export const bootstrapSchema = z.object({
  code: z.string().trim().min(8).max(40),
  username: usernameSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
});

export const registerSchema = z.object({
  token: z.string().min(10).max(200),
  username: usernameSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10).max(200),
  password: passwordSchema,
  /** Requis uniquement si le compte n'a pas encore de mot de passe. */
  username: usernameSchema.optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256).optional(),
  newPassword: passwordSchema,
  /** Requis uniquement si le compte n'a pas encore de mot de passe. */
  username: usernameSchema.optional(),
});

export const totpEnableSchema = z.object({ code: totpCodeSchema });
export const totpDisableSchema = z.object({
  password: z.string().min(1).max(256),
  code: totpCodeSchema,
});

export const profileSchema = z.object({ displayName: displayNameSchema });

export interface SessionUser {
  id: string;
  displayName: string;
  role: Role;
  /** État de l'assistant de première connexion : lu au chargement de la session. */
  onboarding: OnboardingState;
  /** Page d'accueil choisie (l'application l'applique si elle est disponible). */
  homePage: HomePage;
}

/** Identité d'un compte sans les préférences de session (page Compte). */
export type AccountUser = Pick<SessionUser, 'id' | 'displayName' | 'role'>;

export interface SessionInfo {
  authenticated: boolean;
  csrfToken: string;
  user?: SessionUser;
}

export interface IdentityInfo {
  id: string;
  provider: Provider;
  label: string | null;
  createdAt: string;
  /** Données non sensibles propres au fournisseur (ex. scopes Google accordés). */
  details?: Record<string, unknown>;
}

export interface AccountInfo {
  user: AccountUser;
  identities: IdentityInfo[];
  totpEnabled: boolean;
  hasPassword: boolean;
}

export type LoginResult =
  | { status: 'ok' }
  | { status: 'totp_required'; challengeId: string }
  | { status: 'ecoledirecte_mfa'; challengeId: string; question: string; propositions: string[] };

export interface InvitationInfo {
  kind: 'invite' | 'reset';
  needsUsername: boolean;
  expiresAt: string;
}
