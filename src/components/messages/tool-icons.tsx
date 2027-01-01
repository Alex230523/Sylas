import type { ReactNode, Ref } from "react";

/**
 * Les boutons à icône de l'en-tête d'une conversation (1er janvier 2027, maquette « Messages simplifiés ») :
 * favori, chercher, épingler, lu, sourdine, plus. Pas de bibliothèque d'icônes : six tracés, dessinés ici.
 * Chaque bouton garde un nom lisible (`aria-label` et info-bulle) et une cible de 44 px.
 */
const PATHS = {
  star: <path d="M12 3.5l2.6 5.4 5.9.8-4.3 4.1 1 5.8L12 16.9 6.8 19.6l1-5.8L3.5 9.7l5.9-.8z" />,
  search: (
    <>
      <circle cx="11" cy="11" r="6.5" />
      <path d="M20 20l-4.2-4.2" />
    </>
  ),
  pin: <path d="M9 4h6l-1 6 3 3H7l3-3zM12 13v7" />,
  check: <path d="M4 12.5l4.5 4.5L20 6.5" />,
  mute: <path d="M6 9a6 6 0 0 1 9.5-4.9M18 9c0 5 2 6 2 6H9M4 4l16 16M10 19a2 2 0 0 0 4 0" />,
  more: (
    <>
      <circle cx="5" cy="12" r="1.2" />
      <circle cx="12" cy="12" r="1.2" />
      <circle cx="19" cy="12" r="1.2" />
    </>
  ),
  reply: <path d="M10 8L5 12.5 10 17M5 12.5h9a5 5 0 0 1 5 5V19" />,
} satisfies Record<string, ReactNode>;

export type ToolIconName = keyof typeof PATHS;

export function ToolIcon({ name, filled }: { name: ToolIconName; filled?: boolean }) {
  return (
    <svg
      aria-hidden="true"
      width="20"
      height="20"
      viewBox="0 0 24 24"
      fill={filled ? "currentColor" : "none"}
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {PATHS[name]}
    </svg>
  );
}

export function ToolButton({
  icon,
  label,
  pressed,
  disabled,
  popup,
  buttonRef,
  onClick,
}: {
  icon: ToolIconName;
  /** Ce que fait le bouton : lu par les lecteurs d'écran et montré au survol. */
  label: string;
  /** Pour une bascule (favori, épingle, sourdine) : l'icône se remplit quand c'est actif. */
  pressed?: boolean;
  disabled?: boolean;
  popup?: boolean;
  buttonRef?: Ref<HTMLButtonElement>;
  onClick: () => void;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      className="tool-button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-haspopup={popup ? "dialog" : undefined}
      disabled={disabled}
      onClick={onClick}
    >
      <ToolIcon name={icon} filled={pressed} />
    </button>
  );
}
