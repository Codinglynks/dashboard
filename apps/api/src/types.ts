import type { HomePage, OnboardingState, Role } from '@panel/shared';
import type { Bindings } from './env';

export interface AuthContext {
  userId: string;
  displayName: string;
  role: Role;
  onboarding: OnboardingState;
  homePage: HomePage;
  avatarVersion: string | null;
  privacyAccepted: boolean;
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
