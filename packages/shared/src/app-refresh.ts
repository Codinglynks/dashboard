/**
 * Rechargement automatique des clients. Chaque requête /api/* envoie le build de l'application ouverte et le
 * jeton de rechargement qu'elle connaît ; chaque réponse porte le jeton en vigueur et, si la page est périmée
 * (nouveau déploiement ou ordre de rechargement d'un admin), APP_NEED_REFRESH_HEADER = '1'.
 */
export const APP_BUILD_HEADER = 'X-Panel-Build';
export const APP_REFRESH_TOKEN_HEADER = 'X-Panel-Refresh-Token';
export const APP_NEED_REFRESH_HEADER = 'X-Panel-Need-Refresh';
