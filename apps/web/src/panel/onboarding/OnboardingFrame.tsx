import { forwardRef } from 'react';
import type { ReactNode } from 'react';
import { InfoButton, PanelLogo, PanelLogoFullWidth } from '../../edp/components';
import '../../vendor/edp/components/Login/Login.css';
import '../auth/auth.css';
import './onboarding.css';

/**
 * Cadre plein écran de l'assistant : même mise en page que la page de connexion d'EDP (`#login`, `.login-box`,
 * logo, bouton d'information, `h1`). Le composant `Login` d'EDP n'est pas réutilisé tel quel : il rend un
 * `<Outlet />` qui afficherait ici la page courante de l'application.
 */
export const OnboardingFrame = forwardRef<
  HTMLDivElement,
  { title: string; info: string; children: ReactNode }
>(function OnboardingFrame({ title, info, children }, ref) {
  return (
    <div id="login" className="panel-onboarding" ref={ref}>
      <PanelLogoFullWidth className="login-logo" id="outside-container" alt="Logo Panel" />
      <main className="login-box" aria-labelledby="onboarding-title">
        <PanelLogo className="login-logo" id="inside-container" alt="Logo Panel" />
        <InfoButton>{info}</InfoButton>
        <h1 id="onboarding-title" tabIndex={-1}>
          {title}
        </h1>
        {children}
      </main>
      <p className="not-affiliated-mention">Service non affilié à Aplim (École Directe)</p>
    </div>
  );
});
