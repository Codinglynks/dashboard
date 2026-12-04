/**
 * Lien vers la politique de confidentialité (`/privacy`, page publique hors de l'application). Ouvert
 * dans un nouvel onglet pour ne pas perdre un formulaire ou l'assistant en cours.
 */
import type { ReactNode } from 'react';

export const PRIVACY_PATH = '/privacy';

export function PrivacyLink({
  className,
  children = 'Politique de confidentialité',
}: {
  className?: string;
  children?: ReactNode;
}) {
  return (
    <a className={className} href={PRIVACY_PATH} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
