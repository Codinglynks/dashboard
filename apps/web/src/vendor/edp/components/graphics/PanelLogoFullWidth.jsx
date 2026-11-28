// Panel : logo + nom de l'application (remplace le logo pleine largeur d'Ecole Directe Plus, non repris).
import PanelLogo from "./PanelLogo";
import "./PanelLogo.css";

export default function PanelLogoFullWidth({ className = "", id = "", alt = "Panel", ...props }) {
    return (
        <div className={`panel-logo-full-width ${className}`} id={id} role="img" aria-label={alt} {...props}>
            <PanelLogo alt="" aria-hidden="true" />
            <span className="panel-logo-name">Panel</span>
        </div>
    );
}
