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

export const PASSWORD_MIN_LENGTH = 8;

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
  acceptPrivacy: z.literal(true, {
    message: 'Vous devez accepter la politique de confidentialité',
  }),
});

export const registerSchema = z.object({
  token: z.string().min(10).max(200),
  username: usernameSchema,
  password: passwordSchema,
  displayName: displayNameSchema,
  acceptPrivacy: z.literal(true, {
    message: 'Vous devez accepter la politique de confidentialité',
  }),
});

export const resetPasswordSchema = z.object({
  token: z.string().min(10).max(200),
  password: passwordSchema,
  /** Requis uniquement si le compte n'a pas encore de mot de passe. */
  username: usernameSchema.optional(),
  /** Méthodes de connexion à détacher (`InvitationInfo.identities`). */
  unlink: z.array(z.string().max(64)).max(10).optional(),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(256).optional(),
  newPassword: passwordSchema,
  /** Requis uniquement si le compte n'a pas encore de mot de passe. */
  username: usernameSchema.optional(),
});

/** Mot de passe redemandé avant une action sensible (réponse `password_confirmation_required`). */
export const reauthSchema = z.object({ password: z.string().min(1).max(256) });

export const totpEnableSchema = z.object({ code: totpCodeSchema });
export const totpDisableSchema = z.object({
  password: z.string().min(1).max(256),
  code: totpCodeSchema,
});

/** Code TOTP demandé pour déverrouiller le panel Admin. */
export const adminUnlockSchema = z.object({ code: totpCodeSchema });
/** Durée de déverrouillage du panel Admin après un code valide. */
export const ADMIN_UNLOCK_SEC = 15 * 60;

/** Demande du code à la connexion d'un compte admin ; la désactiver exige un code. */
export const totpLoginSettingSchema = z.object({
  required: z.boolean(),
  code: totpCodeSchema.optional(),
});

export const profileSchema = z.object({ displayName: displayNameSchema });

/** Photo de profil déposée sur le panel : JPEG, PNG ou WebP, 256 Ko au plus (recadrée à 256 px côté navigateur). */
export const AVATAR_MAX_BYTES = 256 * 1024;
export const AVATAR_MIMES = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type AvatarMime = (typeof AVATAR_MIMES)[number];

const AVATAR_DATA_URL_PATTERN = new RegExp(
  `^data:(?:${AVATAR_MIMES.join('|')});base64,[A-Za-z0-9+/]+={0,2}$`,
);

export const avatarSchema = z.object({
  dataUrl: z
    .string()
    // Base64 : 4 caractères pour 3 octets, plus l'en-tête « data:… ».
    .max(Math.ceil((AVATAR_MAX_BYTES * 4) / 3) + 64)
    .regex(AVATAR_DATA_URL_PATTERN, 'Image attendue (JPEG, PNG ou WebP)'),
});

export interface SessionUser {
  id: string;
  displayName: string;
  role: Role;
  /** État de l'assistant de première connexion : lu au chargement de la session. */
  onboarding: OnboardingState;
  /** Page d'accueil choisie (l'application l'applique si elle est disponible). */
  homePage: HomePage;
  /** Note (sur 20) au-dessus de laquelle un objectif de moyenne est réparti sur plusieurs contrôles. */
  goalMaxGrade: number;
  /** Version de la photo de profil (date de dépôt), ou null sans photo : sert aussi à invalider le cache. */
  avatarVersion: string | null;
  /** Dernière connexion au compte, tous appareils confondus. */
  lastLoginAt: string;
  /** Politique de confidentialité en vigueur acceptée ; sinon l'application bloque l'accès jusqu'à l'acceptation. */
  privacyAccepted: boolean;
  /** Compte admin sans double authentification : l'application bloque l'accès jusqu'à son ajout. */
  totpSetupRequired: boolean;
  /** Secondes restantes avant le verrouillage du panel Admin (0 = verrouillé). */
  adminUnlockSeconds: number;
  /** Déverrouillé par un appareil de confiance : à reverrouiller en quittant le panel Admin. */
  adminUnlockedByDevice: boolean;
  /** Un appareil de confiance peut ouvrir le panel Admin à la place du code. */
  hasTrustedDevice: boolean;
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
  /** Comptes admin : le code est demandé à la connexion (le panel Admin le demande toujours). */
  totpLoginRequired: boolean;
  hasPassword: boolean;
  /** Version de la photo de profil du panel, ou null sans photo. */
  avatarVersion: string | null;
}

export type LoginResult =
  | { status: 'ok' }
  | { status: 'totp_required'; challengeId: string }
  | { status: 'ecoledirecte_mfa'; challengeId: string; question: string; propositions: string[] };

export interface InvitationInfo {
  kind: 'invite' | 'reset';
  needsUsername: boolean;
  /** Réinitialisation : méthodes de connexion rattachées, hors mot de passe. */
  identities: Pick<IdentityInfo, 'id' | 'provider' | 'label'>[];
  expiresAt: string;
}
