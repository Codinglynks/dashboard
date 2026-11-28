// Panel : icône d'horloge (planification d'un devoir), dessinée pour Panel dans le style des icônes d'EDP.
import "./graphics.css"
export default function ClockIcon({ className = "", id = "", alt, ...props }) {
    return (
        <svg aria-label={alt} aria-hidden={alt ? undefined : true} className={className} id={id} xmlns="http://www.w3.org/2000/svg" viewBox="0 0 110 110" fill="none" {...props}>
            <circle cx="55" cy="55" r="47" className="stroke-text-main" strokeWidth="10" />
            <path d="M55 27V55L73 67" className="stroke-text-main" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
    )
}
