import type { Role } from '@panel/shared';
import type { Bindings } from './env';

export interface AuthContext {
  userId: string;
  displayName: string;
  role: Role;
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
