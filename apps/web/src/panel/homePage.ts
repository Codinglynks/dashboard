import { resolveHomePage, type EdStatus, type GoogleStatus, type HomePage } from '@panel/shared';

/** Libellés des pages d'accueil possibles (mêmes noms que la barre de navigation). */
export const HOME_PAGE_LABEL: Record<HomePage, string> = {
  dashboard: 'Tableau de bord',
  homeworks: 'Cahier de texte',
  agenda: 'Agenda',
  grades: 'Notes',
  messaging: 'Messagerie',
  gmail: 'Gmail',
};

/** Ce qui rend une page d'accueil disponible : École Directe lié (Notes, Messagerie), Gmail connecté. */
export function homePageContext(ed: EdStatus | null, google: GoogleStatus | null) {
  return {
    edLinked: Boolean(ed?.linked),
    googleGmail: Boolean(google?.enabled && google.linked && google.features.gmail),
  };
}

/** Page d'accueil effective (chemin de `/app/:userId/<page>`), avec repli sur le tableau de bord. */
export function effectiveHomePage(
  homePage: HomePage,
  ed: EdStatus | null,
  google: GoogleStatus | null,
): HomePage {
  return resolveHomePage(homePage, homePageContext(ed, google));
}
