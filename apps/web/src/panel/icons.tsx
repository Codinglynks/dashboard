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
