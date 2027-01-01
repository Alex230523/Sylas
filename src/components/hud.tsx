import type { CSSProperties, ReactNode } from "react";
import Link from "@/components/link";
import { ScrollTabs } from "./scroll-tabs";

/**
 * Briques visuelles de SYLAS, thème « clair et calme » (classes de src/app/globals.css).
 * Le fichier garde son nom d'origine (cockpit HUD, ADR 0012) pour ne pas changer les imports.
 * Composants serveur sans état : utilisables partout.
 */

type Span = 2 | 3 | 4 | 5 | 6 | 7 | 8 | 12;

/** Carte titrée du cockpit : fond blanc, coins arrondis, titre en h2 relié par aria-labelledby. */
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
        <span>{title}</span>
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

/** Puce de contexte : pastille et fond légèrement teinté de la couleur du projet (M4 ; la couleur est une donnée). */
export function ContextChip({ label, color }: { label: string; color?: string | null }) {
  return (
    <span
      className="chip"
      data-color={color ? "" : undefined}
      data-tint={color ? "" : undefined}
      style={color ? ({ "--chip": color } as CSSProperties) : undefined}
    >
      {label}
    </span>
  );
}

export type OrbState = "idle" | "listening" | "thinking" | "speaking";

/** L'orbe de SYLAS : un disque bleu qui respire au repos et s'anime quand il réfléchit ou parle. */
export function Orb({ state = "idle", small = false }: { state?: OrbState; small?: boolean }) {
  return <div className={small ? "orb small" : "orb"} data-state={state} aria-hidden="true" />;
}

/** Message d'état vide honnête (« pas de fausses données »). */
export function Empty({ children }: { children: ReactNode }) {
  return <p className="empty">{children}</p>;
}

/**
 * Composants partagés de Mails, Messages et Contacts (Communication V7, étape 03) : avatar, étiquettes, onglets,
 * chargement. Ils suivent les jetons de globals.css et n'ont aucune couleur écrite en dur (la couleur d'un
 * projet est une donnée, transmise par --chip). Voir docs/DESIGN.md, « Composants partagés ».
 */

/** Les canaux reconnus par leur pastille ; un canal inconnu garde ses deux premières lettres sur fond neutre. */
const CHANNEL_MARK: Record<string, string> = {
  whatsapp: "Wa",
  linkedin: "in",
  messenger: "Me",
  instagram: "Ig",
  slack: "Sl",
  imessage: "iM",
  telegram: "Tg",
  signal: "Si",
  mail: "@",
};

export function initials(name: string): string {
  const words = name
    .replace(/[^\p{L}\p{N}\s'-]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
  const first = words[0] ?? "";
  const last = words.length > 1 ? (words.at(-1)?.[0] ?? "") : (first[1] ?? "");
  return first ? (first[0] + last).toLocaleUpperCase("fr") : "?";
}

/**
 * Avatar : photo si elle existe, sinon les initiales ; la pastille du canal en bas à droite ; pour un groupe,
 * une mosaïque de trois membres au plus et « +N ». Décoratif : le nom est toujours écrit à côté.
 */
export function Avatar({
  name,
  photo,
  channel,
  members,
  memberPhotos,
  size = 40,
}: {
  name: string;
  photo?: string | null;
  channel?: string | null;
  /** Les noms des membres d'un groupe, pour la mosaïque. */
  members?: readonly string[];
  /** Les photos des membres qui ont une fiche, par nom ; les autres gardent leur initiale. */
  memberPhotos?: Readonly<Record<string, string>>;
  size?: 24 | 32 | 36 | 40 | 44 | 48 | 56 | 72;
}) {
  const key = channel?.toLocaleLowerCase("fr").replace(/\s+/g, "") ?? null;
  const group = members && members.length > 1 ? members : null;
  return (
    <span className="avatar" data-size={size} aria-hidden="true">
      {group ? (
        // Un cadre à part : la pastille du canal ne compte pas parmi les tuiles.
        <span className="avatar-tiles">
          {group.slice(0, group.length > 3 ? 2 : 3).map((member, i) => (
            <span key={`${member}-${i}`} className="avatar-tile">
              {memberPhotos?.[member] ? (
                // eslint-disable-next-line @next/next/no-img-element -- une photo servie par SYLAS, déjà à la bonne taille
                <img src={memberPhotos[member]} alt="" width={size} height={size} loading="lazy" decoding="async" />
              ) : (
                initials(member).slice(0, 1)
              )}
            </span>
          ))}
          {group.length > 3 && <span className="avatar-tile avatar-more">+{group.length - 2}</span>}
        </span>
      ) : photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- une photo servie par SYLAS, déjà à la bonne taille
        <img src={photo} alt="" width={size} height={size} loading="lazy" decoding="async" />
      ) : (
        initials(name)
      )}
      {key && (
        <span className="avatar-badge" data-channel={key in CHANNEL_MARK ? key : "other"}>
          {CHANNEL_MARK[key] ?? channel!.slice(0, 2)}
        </span>
      )}
    </span>
  );
}

/**
 * Étiquette. « project » : teintée légèrement de la couleur du projet (M4) ; « relation » : contour seul ;
 * « status » : un ton d'état, jamais la couleur seule (le texte dit l'état).
 */
export function Tag({
  kind = "plain",
  color,
  tone,
  children,
}: {
  kind?: "plain" | "project" | "relation" | "status";
  color?: string | null;
  tone?: "ok" | "warning" | "critical" | "info";
  children: ReactNode;
}) {
  return (
    <span
      className="tag"
      data-kind={kind}
      data-tone={tone}
      style={kind === "project" && color ? ({ "--chip": color } as CSSProperties) : undefined}
    >
      {children}
    </span>
  );
}

/** Onglets par adresse (les vues d'une page) : un lien par vue, l'onglet courant marqué pour les lecteurs d'écran. */
export function TabLinks({
  label,
  tabs,
}: {
  label: string;
  tabs: readonly { href: string; label: string; current?: boolean; count?: number | null }[];
}) {
  return (
    <ScrollTabs label={label}>
      {tabs.map((tab) => (
        <Link key={tab.href} href={tab.href} aria-current={tab.current ? "page" : undefined}>
          {tab.label}
          {tab.count != null && tab.count > 0 && <span className="count">{tab.count}</span>}
        </Link>
      ))}
    </ScrollTabs>
  );
}

const LINK_ICONS = {
  back: "M12.5 5l-5 5 5 5",
  next: "M7.5 5l5 5-5 5",
  settings:
    "M10 12.5a2.5 2.5 0 100-5 2.5 2.5 0 000 5zM16.2 12.3a1.4 1.4 0 00.3 1.5l.1.1a1.7 1.7 0 11-2.4 2.4l-.1-.1a1.4 1.4 0 00-2.3 1v.1a1.7 1.7 0 11-3.4 0v-.1a1.4 1.4 0 00-2.4-1l-.1.1a1.7 1.7 0 11-2.4-2.4l.1-.1a1.4 1.4 0 00-1-2.3h-.1a1.7 1.7 0 110-3.4h.1a1.4 1.4 0 001-2.4l-.1-.1a1.7 1.7 0 112.4-2.4l.1.1a1.4 1.4 0 002.3-1v-.1a1.7 1.7 0 113.4 0v.1a1.4 1.4 0 002.4 1l.1-.1a1.7 1.7 0 112.4 2.4l-.1.1a1.4 1.4 0 001 2.3h.1a1.7 1.7 0 110 3.4h-.1a1.4 1.4 0 00-1.3.9z",
} as const;

/** L'icône d'un bouton : un sens (`back`, `next`) ou un réglage (`settings`), jamais une flèche dans le texte. */
export function ButtonIcon({ name }: { name: keyof typeof LINK_ICONS }) {
  return (
    <svg className="btn-icon" aria-hidden="true" width="16" height="16" viewBox="0 0 20 20">
      <path d={LINK_ICONS[name]} />
    </svg>
  );
}

/**
 * Un lien qui est seul (raccourci d'en-tête, saut dans la page, retour, « tout voir », « en ajouter ») se dessine
 * en petit bouton, le même partout (demande d'Alex du 01/01/2027 : plus de mots bleus suivis d'une flèche).
 * Le nom d'une ligne qui ouvre sa fiche et un mot dans une phrase restent des liens texte.
 * `count` : ce qu'il y a à traiter, en pastille (rien si zéro). `current` : la page où l'on est.
 * `icon` : « back » et « next » disent un sens, « settings » mène à un réglage. Jamais de flèche dans le libellé.
 */
export function LinkButton({
  href,
  children,
  count,
  current,
  icon,
  external,
  id,
  label,
  scroll,
}: {
  href: string;
  children: ReactNode;
  count?: number | null;
  current?: boolean;
  icon?: keyof typeof LINK_ICONS;
  /** Un autre site (Actual, Paperless) : s'ouvre dans un nouvel onglet. */
  external?: boolean;
  id?: string;
  /** Le nom lu par un lecteur d'écran, quand le libellé visible ne suffit pas. */
  label?: string;
  /** `false` : la page ne remonte pas en haut après le clic (un filtre qu'on retire). */
  scroll?: boolean;
}) {
  const drawing = icon && <ButtonIcon name={icon} />;
  const content = (
    <>
      {icon !== "next" && drawing}
      {children}
      {count != null && count > 0 && (
        <span className="count">
          {count}
          <span className="sr"> à traiter</span>
        </span>
      )}
      {icon === "next" && drawing}
    </>
  );
  if (external) {
    return (
      <a className="btn small" id={id} href={href} target="_blank" rel="noreferrer" aria-label={label}>
        {content}
      </a>
    );
  }
  return (
    <Link className="btn small" id={id} href={href} scroll={scroll} aria-current={current ? "page" : undefined} aria-label={label}>
      {content}
    </Link>
  );
}

/** Une rangée de boutons-liens : sur téléphone, une seule ligne qui défile de côté (`.quick-links`). */
export function LinkButtons({ label, children }: { label: string; children: ReactNode }) {
  return (
    <nav className="cluster quick-links" aria-label={label}>
      {children}
    </nav>
  );
}

/** Chargement : des lignes grises qui gardent la place, annoncées une fois aux lecteurs d'écran. */
export function Skeleton({ lines = 3, label = "Chargement…" }: { lines?: number; label?: string }) {
  return (
    <div className="skeleton" role="status" aria-live="polite">
      <span className="sr">{label}</span>
      {Array.from({ length: lines }, (_, i) => (
        <span key={i} className="skeleton-line" aria-hidden="true" />
      ))}
    </div>
  );
}
