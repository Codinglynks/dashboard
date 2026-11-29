import BottomSheet from "../generic/PopUps/BottomSheet";
import "./LoginBottomSheet.css";

// Repris d'Ecole Directe Plus (MIT, Copyright (c) 2024 Magic-Fish), src/components/Login/LoginBottomSheet.jsx.
// Panel : la feuille s'ouvre quand le jeton École Directe a expiré côté serveur ; le formulaire de reconnexion
// (fourni par Panel) rattache à nouveau École Directe au compte. Plus de reconnexion automatique à partir
// d'identifiants stockés dans le navigateur.
export default function LoginBottomSheet({ onClose, logout, explanation = "Votre session École Directe a expiré", children, ...props }) {
    return (
        <BottomSheet heading="Reconnexion" className="login-bottom-sheet" resizingBreakpointsProps={[0, 50, 75, 95]} firstResizingBreakpoint={2} onClose={onClose} {...props} >
            <p className="explanation">{explanation}</p>
            {children}
            {logout && <div id="login-bs-logout" onClick={logout} role="button" tabIndex={0}>Se déconnecter</div>}
        </BottomSheet>
    )
}
