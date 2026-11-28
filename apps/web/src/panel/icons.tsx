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

export function TasksIcon(props: IconProps) {
  return (
    <Svg {...props}>
      <rect
        x="14"
        y="12"
        width="72"
        height="78"
        rx="12"
        className="stroke-text-main"
        strokeWidth="6"
      />
      <path
        d="M27 35 L33 41 L44 29"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M53 35 H73" className="stroke-text-main" strokeWidth="6" strokeLinecap="round" />
      <path
        d="M27 62 L33 68 L44 56"
        className="stroke-text-main"
        strokeWidth="6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path d="M53 62 H73" className="stroke-text-main" strokeWidth="6" strokeLinecap="round" />
    </Svg>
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
