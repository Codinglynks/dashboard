import type { HomePage, OnboardingState, Role } from '@panel/shared';
import type { Bindings } from './env';

export interface AuthContext {
  userId: string;
  displayName: string;
  role: Role;
  onboarding: OnboardingState;
  homePage: HomePage;
  goalMaxGrade: number;
  avatarVersion: string | null;
  /** Dernière connexion au compte, tous appareils confondus (secondes epoch). */
  lastLoginTs: number;
  privacyAccepted: boolean;
  /** Compte admin sans double authentification active. */
  totpSetupRequired: boolean;
  /** Fin du déverrouillage du panel Admin (secondes epoch), ou null. */
  adminUnlockedUntil: number | null;
  /** Déverrouillé par un appareil de confiance : seulement le temps de cette ouverture. */
  adminUnlockedByDevice: boolean;
  /** Compte admin avec au moins un appareil de confiance. */
  hasTrustedDevice: boolean;
  /** Dernière connexion ou confirmation du mot de passe dans cette session (secondes epoch). */
  authenticatedAt: number;
  sessionId: string;
  csrfToken: string;
}

export type AppEnv = {
  Bindings: Bindings;
  Variables: {
    ip: string;
    auth?: AuthContext;
  };
};
