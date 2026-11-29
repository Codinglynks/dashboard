// Panel : illustration neutre et originale pour les états vides et les chargements
// (remplace la mascotte d'Ecole Directe Plus, non reprise).
import "./EmptyStateIllustration.css";

export default function EmptyStateIllustration({ className = "", id = "", alt = "", animated = false, ...props }) {
    return (
        <svg className={`empty-state-illustration${animated ? " animated" : ""} ${className}`} id={id} viewBox="0 0 120 100" role={alt ? "img" : "presentation"} aria-label={alt || undefined} aria-hidden={alt ? undefined : "true"} xmlns="http://www.w3.org/2000/svg" {...props}>
            <rect x="30" y="14" width="64" height="74" rx="10" className="esi-card esi-card-back" />
            <rect x="22" y="22" width="64" height="70" rx="10" className="esi-card esi-card-front" />
            <rect x="32" y="36" width="36" height="6" rx="3" className="esi-line" />
            <rect x="32" y="50" width="26" height="6" rx="3" className="esi-line" />
            <rect x="32" y="64" width="16" height="6" rx="3" className="esi-line" />
            <g className="esi-badge">
                <circle cx="82" cy="72" r="14" className="esi-badge-circle" />
                <path d="M75 72.5 L80 77.5 L89 67" className="esi-badge-check" />
            </g>
        </svg>
    );
}
