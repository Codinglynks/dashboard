import { z } from 'zod';

export const GOOGLE_SCOPES = {
  login: ['openid', 'email', 'profile'],
  calendar: [
    'https://www.googleapis.com/auth/calendar.events',
    'https://www.googleapis.com/auth/calendar.readonly',
  ],
  gmail: ['https://www.googleapis.com/auth/gmail.readonly'],
  gmail_send: ['https://www.googleapis.com/auth/gmail.send'],
  gmail_modify: ['https://www.googleapis.com/auth/gmail.modify'],
} as const;

export const googleFeatureSchema = z.enum(['calendar', 'gmail', 'gmail_send', 'gmail_modify']);
export type GoogleFeature = z.infer<typeof googleFeatureSchema>;

/** Scopes nécessaires pour considérer une fonctionnalité comme active. */
export const FEATURE_REQUIRED_SCOPES: Record<GoogleFeature, string[]> = {
  calendar: ['https://www.googleapis.com/auth/calendar.events'],
  gmail: ['https://www.googleapis.com/auth/gmail.readonly'],
  gmail_send: ['https://www.googleapis.com/auth/gmail.send'],
  gmail_modify: ['https://www.googleapis.com/auth/gmail.modify'],
};

export function featuresFromScopes(scopes: string[]): Record<GoogleFeature, boolean> {
  const has = (f: GoogleFeature) => FEATURE_REQUIRED_SCOPES[f].every((s) => scopes.includes(s));
  return {
    calendar: has('calendar'),
    gmail: has('gmail'),
    gmail_send: has('gmail_send'),
    gmail_modify: has('gmail_modify'),
  };
}

/** Connexion par FedCM : id_token Google remis par le navigateur. */
export const googleFedcmSchema = z.object({ token: z.string().min(1).max(4096) });

export interface GoogleFedcmStart {
  clientId: string;
  nonce: string;
}

export const googleConnectSchema = z.object({
  feature: googleFeatureSchema.nullable(),
});

export interface GoogleStatus {
  /** Faux quand GOOGLE_CLIENT_ID/SECRET sont omis : l'intégration Google est ignorée. */
  enabled: boolean;
  /** Faux quand Google est désactivé ou que `DISABLE_GMAIL` est défini sur l'instance. */
  gmailEnabled: boolean;
  linked: boolean;
  email: string | null;
  features: Record<GoogleFeature, boolean>;
  /** Le jeton d'actualisation est absent ou révoqué : il faut reconnecter Google. */
  needsReauth: boolean;
}
