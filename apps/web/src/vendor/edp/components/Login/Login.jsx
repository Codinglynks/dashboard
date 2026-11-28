import { Link, Outlet } from "react-router-dom";
import InfoButton from "../generic/Informative/InfoButton";

import PanelLogo from "../graphics/PanelLogo";
import PanelLogoFullWidth from "../graphics/PanelLogoFullWidth";

import "./Login.css";

// Panel : mise en page de la page de connexion d'EDP. Le formulaire (identifiant Panel + TOTP, École Directe +
// QCM, Google) est fourni par Panel (`children`) ; publicité EDP Unblock, liens Discord/GitHub, mentions
// légales et numéro de version d'EDP retirés.
export default function Login({ title = "Connexion", info = "Connectez-vous avec votre compte Panel, École Directe ou Google.", footer = null, children }) {

    // JSX
    return (
        <div id="login">
            <Link to="/">
                <PanelLogoFullWidth className="login-logo" id="outside-container" alt="Logo Panel" />
            </Link>
            <div className="login-box">
                <PanelLogo className="login-logo" id="inside-container" alt="Logo Panel" />
                <InfoButton>{info}</InfoButton>
                <h1>{title}</h1>
                {children}
            </div>
            <p className="not-affiliated-mention">
                Service non affilié à Aplim (École Directe)
            </p>
            {footer && <p className="policy">{footer}</p>}
            <Outlet />
        </div>
    );
}