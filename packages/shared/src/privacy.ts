/**
 * Version de la politique de confidentialité (date de dernière mise à jour, suivie d'un numéro le même jour). Changer cette valeur après une
 * modification de fond de la page /privacy redemande l'acceptation à tous les comptes.
 */
export const PRIVACY_POLICY_VERSION = '2026-12-22.2';

/**
 * En-tête envoyé par les clients qui savent afficher la page d'acceptation. Sans lui (ancienne version de
 * l'application encore ouverte ou en cache), une session dont la politique n'est pas acceptée est fermée.
 */
export const PRIVACY_CLIENT_HEADER = 'X-Panel-Privacy-Consent';
