import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import { App } from './App';
import { SessionProvider } from './session';
// Thème Ecole Directe Plus (MIT, voir vendor/edp/LICENSE.md) puis styles de l'application.
import './vendor/edp/tokens.css';
import './vendor/edp/graphics.css';
import './vendor/edp/Header.css';
import './vendor/edp/Grades.css';
import './styles.css';

/** Le thème suit le système ; la classe `dark` ou `light` est posée sur <html> (sélecteurs EDP). */
function applyTheme(): void {
  const dark = window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? true;
  document.documentElement.classList.toggle('dark', dark);
  document.documentElement.classList.toggle('light', !dark);
}
applyTheme();
window.matchMedia?.('(prefers-color-scheme: dark)').addEventListener?.('change', applyTheme);

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <SessionProvider>
        <App />
      </SessionProvider>
    </BrowserRouter>
  </StrictMode>,
);
