/**
 * Icônes de navigation des pages propres au panel (Tâches, Agenda, Gmail, Admin), dessinées pour Panel
 * dans le même style que les icônes du header d'EDP (trait de 6, classes `stroke-text-main` /
 * `fill-text-main` colorées par le thème).
 */
import type { SVGProps } from 'react';

type IconProps = SVGProps<SVGSVGElement> & { alt?: string };

function Svg({ alt, children, ...props }: IconProps) {
  return (
    <svg
      aria-label={alt}
      aria-hidden={alt ? undefined : true}
      viewBox="0 0 100 100"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      {...props}
    >
      {children}
    </svg>
  );
}

export function AgendaIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect
        x="9"
        y="17"
        width="82"
        height="72"
        rx="12"
        className="stroke-text-main"
        strokeWidth="6"
      />
      <path d="M9 38 H91" className="stroke-text-main" strokeWidth="6" />
      <path
        d="M30 9 V25 M70 9 V25"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="33" cy="58" r="6" className="fill-text-main" />
      <circle cx="50" cy="58" r="6" className="fill-text-main" />
      <circle cx="33" cy="74" r="6" className="fill-text-main" />
      <rect x="60" y="52" width="18" height="28" rx="5" className="fill-text-main" />
    </Svg>
  );
}

/** Enveloppe cochée : « Pas de réponse à donner », au trait des actions du MessageReader d'EDP. */
export function MailCheckIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        d="M92 46 V32 C92 26 88 22 82 22 H18 C12 22 8 26 8 32 V68 C8 74 12 78 18 78 H46 M10 27 L45 54 C48 56 52 56 55 54 L90 27 M60 72 L72 84 L93 61"
        className="stroke-text-main"
        strokeWidth="8"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function MailIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect
        x="8"
        y="20"
        width="84"
        height="62"
        rx="12"
        className="stroke-text-main"
        strokeWidth="6"
      />
      <path
        d="M12 26 L50 56 L88 26"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinejoin="round"
      />
    </Svg>
  );
}

export function AdminIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        d="M50 8 L84 21 V46 C84 68 69 84 50 92 C31 84 16 68 16 46 V21 Z"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinejoin="round"
      />
      <circle cx="50" cy="42" r="10" className="stroke-text-main" strokeWidth="6" />
      <path
        d="M32 70 C36 60 43 56 50 56 C57 56 64 60 68 70"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** « Plus » : trois points dans un rectangle arrondi, même trait que les autres icônes de navigation. */
export function MoreIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect
        x="12"
        y="22"
        width="76"
        height="56"
        rx="14"
        className="stroke-text-main"
        strokeWidth="6"
      />
      <circle cx="32" cy="50" r="5" className="fill-text-main" />
      <circle cx="50" cy="50" r="5" className="fill-text-main" />
      <circle cx="68" cy="50" r="5" className="fill-text-main" />
    </Svg>
  );
}

/**
 * Paramètres : la roue crantée de l'icône `SettingsIcon` d'EDP, agrandie au gabarit des icônes de navigation
 * (cadre de 100, trait de 6, `stroke-text-main`) pour s'aligner sur les autres entrées de la feuille « Plus ».
 */
export function SettingsIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <g transform="translate(50 50) scale(3.73) translate(-17.5 -17.5)">
        <path
          d="M17.5 20.875C19.364 20.875 20.875 19.364 20.875 17.5C20.875 15.636 19.364 14.125 17.5 14.125C15.636 14.125 14.125 15.636 14.125 17.5C14.125 19.364 15.636 20.875 17.5 20.875Z"
          className="stroke-text-main"
          strokeWidth="1.6"
        />
        <path
          d="M19.4861 6.42127C19.0725 6.25 18.5484 6.25 17.5 6.25C16.4516 6.25 15.9275 6.25 15.5139 6.42127C14.9626 6.64963 14.5246 7.08765 14.2963 7.63896C14.192 7.89063 14.1512 8.18331 14.1352 8.61024C14.1118 9.23764 13.79 9.81838 13.2463 10.1323C12.7026 10.4462 12.0388 10.4345 11.4837 10.1411C11.106 9.94146 10.8321 9.83045 10.5621 9.7949C9.97042 9.717 9.37207 9.87733 8.89865 10.2406C8.54358 10.5131 8.28149 10.967 7.75731 11.8749C7.23312 12.7828 6.97103 13.2368 6.91261 13.6805C6.83473 14.2721 6.99505 14.8705 7.35832 15.3439C7.52413 15.56 7.75716 15.7416 8.11884 15.9689C8.65052 16.303 8.99262 16.8721 8.99259 17.5C8.99256 18.1279 8.65047 18.6969 8.11882 19.0309C7.7571 19.2583 7.52404 19.4399 7.35821 19.6561C6.99494 20.1295 6.83461 20.7277 6.91251 21.3194C6.97092 21.7631 7.23301 22.2171 7.75719 23.125C8.28139 24.0329 8.54348 24.4869 8.89854 24.7593C9.37196 25.1225 9.9703 25.2829 10.5619 25.205C10.832 25.1695 11.1059 25.0584 11.4835 24.8588C12.0386 24.5654 12.7025 24.5537 13.2463 24.8676C13.79 25.1816 14.1118 25.7623 14.1352 26.3899C14.1512 26.8167 14.192 27.1094 14.2963 27.3611C14.5246 27.9123 14.9626 28.3504 15.5139 28.5788C15.9275 28.75 16.4516 28.75 17.5 28.75C18.5484 28.75 19.0725 28.75 19.4861 28.5788C20.0373 28.3504 20.4754 27.9123 20.7037 27.3611C20.8079 27.1094 20.8488 26.8167 20.8648 26.3897C20.8882 25.7623 21.2099 25.1816 21.7536 24.8676C22.2973 24.5536 22.9612 24.5654 23.5164 24.8588C23.894 25.0584 24.1679 25.1693 24.4379 25.2049C25.0295 25.2829 25.6279 25.1225 26.1013 24.7593C26.4563 24.4868 26.7185 24.0329 27.2426 23.1249C27.7669 22.217 28.029 21.7631 28.0874 21.3194C28.1652 20.7277 28.0049 20.1293 27.6416 19.6559C27.4758 19.4398 27.2427 19.2581 26.881 19.0309C26.3495 18.6969 26.0074 18.1277 26.0074 17.4999C26.0074 16.872 26.3495 16.3031 26.881 15.9691C27.2428 15.7417 27.4759 15.5602 27.6418 15.3439C28.005 14.8706 28.1653 14.2722 28.0875 13.6806C28.0291 13.2369 27.767 12.7829 27.2427 11.875C26.7186 10.9671 26.4565 10.5131 26.1014 10.2407C25.628 9.8774 25.0296 9.71708 24.438 9.79498C24.168 9.83053 23.8942 9.94153 23.5164 10.1411C22.9613 10.4345 22.2974 10.4463 21.7537 10.1323C21.2099 9.8184 20.8882 9.23762 20.8648 8.61018C20.8488 8.18329 20.8079 7.89062 20.7037 7.63896C20.4754 7.08765 20.0373 6.64963 19.4861 6.42127Z"
          className="stroke-text-main"
          strokeWidth="1.6"
        />
      </g>
    </Svg>
  );
}

/** Hors ligne : nuage barré, même trait que les autres icônes du panel. */
export function OfflineIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        d="M30 78 H72 C83 78 91 70 91 59 C91 48 83 40 72 40 C69 27 58 19 46 19 C31 19 20 31 20 45 C13 47 9 54 9 61 C9 70 17 78 26 78"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M16 12 L84 88" className="stroke-text-main" strokeWidth="6" strokeLinecap="round" />
    </Svg>
  );
}

/** Clavier : raccourcis (Paramètres). */
export function KeyboardIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect
        x="7"
        y="22"
        width="86"
        height="56"
        rx="12"
        className="stroke-text-main"
        strokeWidth="6"
      />
      <path
        d="M24 40 H26 M41 40 H43 M58 40 H60 M75 40 H77 M34 60 H66"
        className="stroke-text-main"
        strokeWidth="7"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** Curseurs : réglages avancés (Paramètres). */
export function SlidersIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        d="M10 28 H50 M74 28 H90 M10 72 H26 M50 72 H90"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
      />
      <circle cx="62" cy="28" r="12" className="stroke-text-main" strokeWidth="6" />
      <circle cx="38" cy="72" r="12" className="stroke-text-main" strokeWidth="6" />
    </Svg>
  );
}

/** Cloche : notifications (Paramètres). */
export function BellIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <path
        d="M50 12 C34 12 24 24 24 40 V54 C24 61 14 65 14 74 H86 C86 65 76 61 76 54 V40 C76 24 66 12 50 12 Z"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M39 86 C41 90 45 92 50 92 C55 92 59 90 61 86"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
      />
    </Svg>
  );
}

/** Cible : objectif de moyenne d'une matière (Notes), à côté du « + » de simulation et de l'œil. */
export function TargetIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <circle cx="50" cy="50" r="42" className="stroke-text-main" strokeWidth="9" />
      <circle cx="50" cy="50" r="21" className="stroke-text-main" strokeWidth="9" />
      <circle cx="50" cy="50" r="6" className="fill-text-main" />
    </Svg>
  );
}
