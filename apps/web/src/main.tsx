import { StrictMode } from 'react';
import type { ComponentType, ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
// Police Inter servie depuis notre origine (paquet npm), comme le thème d'Ecole Directe Plus l'attend.
import '@fontsource-variable/inter';
// Interface d'Ecole Directe Plus (MIT, voir vendor/edp/LICENSE.md et NOTICE.md) : styles globaux et thèmes.
import './vendor/edp/App.css';
// Panel : échelle de l'interface (base rem adaptée à la hauteur de fenêtre) et tokens de design.
import './panel/tokens.css';
// Panel : popups et éléments flottants (tailles, défilement, empilement) sur les tokens.
import './panel/floating.css';
// Panel : version mobile et tactile (défilement, navigation, zones tactiles, gestes).
import './panel/mobile.css';
// Panel : filtre du HTML des messages, en complément de celui d'EDP.
import './edp/sanitizer';
import VNotifications from './vendor/edp/components/generic/PopUps/Notification';
import { App } from './App';
import { applyDocumentSettings, readStoredSettings } from './edp/EdpProvider';
import { SessionProvider } from './session';
import { registerServiceWorker } from './panel/offline/register';

const Notifications = VNotifications as ComponentType<{ children: ReactNode }>;

// Thème et mode d'affichage appliqués dès le premier rendu (y compris sur la page de connexion).
applyDocumentSettings(readStoredSettings());
// Hors ligne : l'application et les données déjà consultées restent disponibles (sw/service-worker.ts).
registerServiceWorker();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Notifications>
      {/* Comme react-router 6 : une navigation s’affiche aussitôt, sans `startTransition`. */}
      <BrowserRouter useTransitions={false}>
        <SessionProvider>
          <App />
        </SessionProvider>
      </BrowserRouter>
    </Notifications>
  </StrictMode>,
);
