// Panel : logo original de l'application (remplace le logo d'Ecole Directe Plus, non repris).
import "./PanelLogo.css";

export default function PanelLogo({ className = "", id = "", alt = "Logo Panel", ...props }) {
    return (
        <svg className={`panel-logo ${className}`} id={id} viewBox="0 0 64 64" role="img" aria-label={alt} xmlns="http://www.w3.org/2000/svg" {...props}>
            <rect x="4" y="4" width="56" height="56" rx="16" className="panel-logo-background" />
            <rect x="16" y="17" width="32" height="7" rx="3.5" className="panel-logo-bar" />
            <rect x="16" y="29" width="22" height="7" rx="3.5" className="panel-logo-bar" />
            <rect x="16" y="41" width="12" height="7" rx="3.5" className="panel-logo-bar" />
            <circle cx="43" cy="44.5" r="5.5" className="panel-logo-dot" />
        </svg>
    );
}
