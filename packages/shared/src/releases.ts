/** Release GitHub (version majeure) exposée par l'API. Un déploiement sans release est un hotfix : rien n'est annoncé. */
export interface ReleaseDto {
  /** Tag Git, sert d'identifiant (« v1.2.0 »). */
  tag: string;
  /** Numéro affiché, sans le « v » du tag. */
  version: string;
  /** Titre de la release, vide s'il ne fait que répéter le tag. */
  title: string;
  /** Notes de la release (Markdown). */
  notes: string;
  publishedAt: string;
  /** Commits depuis la release précédente, du plus récent au plus ancien, sans les fusions. */
  commits: { sha: string; title: string }[];
}

export interface ReleaseResponse {
  /** null : aucune release publiée, ou lecture de GitHub non configurée. */
  release: ReleaseDto | null;
  /** La release est sortie après la création du compte et n'a pas encore été fermée par l'utilisateur. */
  unread: boolean;
}
