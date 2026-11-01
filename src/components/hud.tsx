import type { CSSProperties, ReactNode } from "react";

/**
 * Briques visuelles du cockpit HUD (classes définies dans src/app/globals.css).
 * Composants serveur sans état : utilisables partout.
 */

type Span = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 12;

/** Widget du cockpit : cadre à coins lumineux et étiquette « ◢ TITRE ». */
export function Panel({
  id,
  title,
  aside,
  span = 4,
  children,
}: {
  id: string;
  title: string;
  aside?: ReactNode;
  span?: Span;
  children: ReactNode;
}) {
  return (
    <section className={`panel s${span}`} aria-labelledby={`t-${id}`} id={id}>
      <h2 id={`t-${id}`} className="lbl">
        <span>◢ {title}</span>
        {aside !== undefined && <span>{aside}</span>}
      </h2>
      {children}
    </section>
  );
}

export type Status = "ok" | "warning" | "critical" | "unknown";

const STATUS_TEXT: Record<Status, string> = { ok: "OK", warning: "À surveiller", critical: "Critique", unknown: "Inconnu" };

/** Pastille d'état ; le texte reste lisible par les lecteurs d'écran. */
export function StatusDot({ status, label }: { status: Status; label?: string }) {
  return (
    <span className="mono tiny">
      <span className="dot" data-status={status} aria-hidden="true" />
      {label ?? STATUS_TEXT[status]}
    </span>
  );
}

/** Puce de contexte avec sa pastille de couleur (la couleur est une donnée du contexte). */
export function ContextChip({ label, color }: { label: string; color?: string | null }) {
  return (
    <span className="chip" data-color={color ? "" : undefined} style={color ? ({ "--chip": color } as CSSProperties) : undefined}>
      {label}
    </span>
  );
}

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

/** L'orbe de SYLAS : respire au repos, s'anime quand il réfléchit ou parle. */
export function Orb({ state = "idle", small = false }: { state?: OrbState; small?: boolean }) {
  return <div className={small ? "orb small" : "orb"} data-state={state} aria-hidden="true" />;
}

/** Message d'état vide honnête (« pas de fausses données »). */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}
