/**
 * Raccourcis clavier affichés dans la page Paramètres d'EDP (Ctrl + Alt + …), gérés ici pour le panel :
 *  - T : alterner thème clair / sombre ;  D : alterner le mode d'affichage ;  F : plein écran ;
 *  - ← / → : page précédente / suivante ;  ↑ / ↓ : élève précédent / suivant ;
 *  - 1 à 7 : accueil, notes, cahier de texte, agenda, messagerie, paramètres, compte ;
 *  - M : cibler le sélecteur de compte.
 */
import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useEdp } from '../edp/EdpProvider';
import { actualTheme } from '../edp/EdpProvider';

const DISPLAY_MODES = ['quality', 'balanced', 'performance'];
const NUMBERED = ['dashboard', 'grades', 'homeworks', 'agenda', 'messaging', 'settings', 'account'];
/** Touches 1 à 7, y compris sur un clavier AZERTY sans Maj (&, é, ", ', (, -, è). */
const DIGIT_KEYS: Record<string, number> = {
  '1': 0,
  '&': 0,
  '2': 1,
  é: 1,
  '~': 1,
  '3': 2,
  '"': 2,
  '#': 2,
  '4': 3,
  "'": 3,
  '{': 3,
  '5': 4,
  '(': 4,
  '[': 4,
  '6': 5,
  '-': 5,
  '|': 5,
  '7': 6,
  è: 6,
  '`': 6,
};

export function useEdpShortcuts(pages: string[], onNotify?: (message: string) => void): void {
  const edp = useEdp();
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    const settings = edp.useUserSettings();
    const current = () => location.pathname.split('/')[3] ?? 'dashboard';
    const go = (page: string) => navigate(`/app/${edp.activeAccount}/${page}`);

    const handler = (event: KeyboardEvent) => {
      if (!event.ctrlKey || !event.altKey) return;
      // Visite guidée en cours : les raccourcis ne naviguent pas sous les bulles.
      if (document.body.dataset.panelTour) return;
      const key = event.key;
      const lower = key.toLowerCase();
      let handled = true;
      if (lower === 't') {
        const next = actualTheme(settings.get('displayTheme')) === 'dark' ? 'light' : 'dark';
        settings.set('displayTheme', next);
        onNotify?.(`Thème ${next === 'dark' ? 'sombre' : 'clair'} activé`);
      } else if (lower === 'd') {
        const mode = String(settings.get('displayMode') ?? 'quality');
        const next = DISPLAY_MODES[(DISPLAY_MODES.indexOf(mode) + 1) % DISPLAY_MODES.length]!;
        settings.set('displayMode', next);
        onNotify?.(`Mode d’affichage : ${next}`);
      } else if (lower === 'f') {
        edp.setIsFullScreen(!edp.isFullScreen);
      } else if (lower === 'm') {
        document.querySelector<HTMLElement>('#account-selector #active-account')?.focus();
      } else if (key === 'ArrowRight' || key === 'ArrowLeft') {
        const index = pages.indexOf(current());
        const next =
          index === -1 ? pages.indexOf('dashboard') : index + (key === 'ArrowRight' ? 1 : -1);
        go(pages[Math.max(0, Math.min(pages.length - 1, next))] ?? 'dashboard');
      } else if (key === 'ArrowUp' || key === 'ArrowDown') {
        const count = edp.accountsListState.length;
        const next = Math.max(
          0,
          Math.min(count - 1, edp.activeAccount + (key === 'ArrowDown' ? 1 : -1)),
        );
        if (next !== edp.activeAccount) edp.setActiveAccount(next);
      } else if (key in DIGIT_KEYS) {
        const page = NUMBERED[DIGIT_KEYS[key]!]!;
        if (pages.includes(page) || page === 'settings' || page === 'account') go(page);
      } else {
        handled = false;
      }
      if (handled) event.preventDefault();
    };
    document.addEventListener('keydown', handler);
    return () => document.removeEventListener('keydown', handler);
  }, [edp, navigate, location.pathname, pages, onNotify]);
}
