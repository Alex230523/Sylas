"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { FICHE_PARAM, mergeFiche, parseFicheRef, type Fiche, type FicheAction, type FicheKind } from "@/lib/fiche";
import { ReconfirmIdentity } from "../auth/reconfirm";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { ApiError, api } from "../use-api";

/**
 * Les fenêtres d'Aujourd'hui (plan unique 18, maquette M6) : une seule fiche
 * active sur voile gris — badge en haut à gauche, croix à droite, titre puis
 * date, détails en deux colonnes, « Lié dans SYLAS » en rangées bordées, deux
 * actions au plus.
 *
 * L'adresse porte la fiche ouverte (`?fiche=tache:<id>`) : un lien direct
 * l'ouvre, « précédent » la ferme, et une fiche ouverte depuis une autre se
 * referme sur la première. Le contenu connu du fil s'affiche tout de suite ;
 * le reste est relu à l'ouverture, par une route qui vérifie les droits.
 * Échap, la croix et un clic sur le voile ferment ; le focus revient sur la
 * ligne qui l'a ouverte, la page ne défile pas.
 */

/** Marque d'une entrée d'historique ajoutée par une fiche : la fermer revient en arrière plutôt que de remplacer l'adresse. */
const PUSHED = "sylasFiche";

function urlWith(ref: string | null): string {
  const params = new URLSearchParams(window.location.search);
  if (ref) params.set(FICHE_PARAM, ref);
  else params.delete(FICHE_PARAM);
  const query = params.toString();
  return `${window.location.pathname}${query ? `?${query}` : ""}${window.location.hash}`;
}

/**
 * La fiche ouverte se lit dans l'adresse elle-même, pas dans `useSearchParams` : un clic arrivé
 * pendant l'hydratation de la page change l'adresse avant que le routeur ne l'écoute, et la
 * fenêtre ne s'ouvrait pas (premier clic après le chargement). Ouvrir, fermer et « précédent »
 * préviennent la fenêtre.
 */
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((listener) => listener());
function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("popstate", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("popstate", listener);
  };
}
const currentRef = () => new URLSearchParams(window.location.search).get(FICHE_PARAM);
const noRef = () => null;

/** Ouvre une fiche (ou en enchaîne une autre) : une entrée d'historique de plus. */
export function openFiche(ref: string) {
  window.history.pushState({ ...window.history.state, [PUSHED]: true }, "", urlWith(ref));
  notify();
}

function closeFiche() {
  // Ouverte par un clic : on revient en arrière (la fiche précédente, ou la page). Ouverte par un lien direct : on retire le paramètre.
  if ((window.history.state as Record<string, unknown> | null)?.[PUSHED]) window.history.back();
  else {
    window.history.replaceState(window.history.state, "", urlWith(null));
    notify();
  }
}

type Status = { ref: string } & (
  { state: "loading" } | { state: "ready"; fiche: Fiche } | { state: "error"; message: string; locked: boolean; missing: boolean }
);

export type FichePreview = { fiche: Fiche; pin: boolean };

/** Où une sorte de fiche se gère, quand ce n'est pas ici (« Voyage » : dans Vacances seulement). */
const ELSEWHERE: Partial<Record<FicheKind, { label: string; href: string }>> = {
  voyage: { label: "Ouvrir Vacances", href: "/voyages" },
};

export function FicheHost({
  previews = {},
  kinds,
}: {
  previews?: Record<string, FichePreview>;
  /** Les sortes que cet espace ouvre ; les autres renvoient vers le leur (plan unique 19). */
  kinds: readonly FicheKind[];
}) {
  const ref = useSyncExternalStore(subscribe, currentRef, noRef);
  // Le brouillon d'un message et les actions déjà faites ne valent que pour la fiche ouverte.
  const [drafting, setDrafting] = useState<{ ref: string; text: string; hint: string; copied: string } | null>(null);
  const [done, setDone] = useState<{ ref: string; labels: string[]; notice: string } | null>(null);
  // Plan unique 21 : une date à choisir (« Reporter ») et ce qu'une copie vient de faire, pour la fiche ouverte.
  const [choosing, setChoosing] = useState<{ ref: string; action: Extract<FicheAction, { kind: "date" }>; value: string } | null>(null);
  const [copied, setCopied] = useState<{ ref: string; notice: string } | null>(null);
  // Plan unique 22 : le périmètre d'une action sur plusieurs éléments, montré avant qu'elle parte.
  const [confirming, setConfirming] = useState<{ ref: string; action: Extract<FicheAction, { kind: "confirm" }> } | null>(null);
  const router = useRouter();
  const dialog = useRef<HTMLDialogElement>(null);
  const [loaded, setStatus] = useState<Status | null>(null);
  const [attempt, setAttempt] = useState(0);
  const { busy, error, errorCode, run } = useAction();
  const preview = ref ? previews[ref] : undefined;
  const parsed = parseFicheRef(ref);
  const elsewhere = parsed && !kinds.includes(parsed.kind) ? (ELSEWHERE[parsed.kind] ?? { label: "Retour à l'accueil", href: "/" }) : null;
  const remote = elsewhere ? null : parsed;

  // Relire la fiche à chaque ouverture (et à chaque « Réessayer ») : jamais une fiche d'avant-hier en cache.
  useEffect(() => {
    if (!remote || !ref) return;
    let alive = true;
    setStatus({ ref, state: "loading" });
    api<{ fiche: Fiche }>(`/api/aujourdhui/fiches/${encodeURIComponent(ref)}`)
      .then((result) => alive && setStatus({ ref, state: "ready", fiche: result.fiche }))
      .catch((e: unknown) => {
        if (!alive) return;
        const code = e instanceof ApiError ? e.code : "";
        setStatus({
          ref,
          state: "error",
          message: e instanceof Error ? e.message : String(e),
          locked: code === "FORBIDDEN",
          missing: code === "NOT_FOUND",
        });
      });
    return () => {
      alive = false;
    };
    // `remote` se recalcule à chaque rendu ; la référence suffit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ref, attempt]);

  const open = Boolean(ref);
  // L'état de lecture ne vaut que pour la fiche qu'il concerne : une fiche du fil n'hérite pas d'une erreur d'avant.
  const status: Status | { state: "idle" } = !remote || !ref ? { state: "idle" } : loaded?.ref === ref ? loaded : { ref, state: "loading" };
  // Ouvrir et fermer le <dialog> natif avec l'adresse. Effet « de mise en page » : sa fermeture passe
  // avant le retrait du DOM quand on quitte la page (un lien suivi depuis la fiche), sans voile resté.
  useLayoutEffect(() => {
    const el = dialog.current;
    if (!el) return;
    if (open && !el.open) el.showModal();
    if (!open && el.open) el.close();
  }, [open]);
  useLayoutEffect(() => {
    const el = dialog.current;
    return () => {
      if (el?.open) el.close();
    };
  }, []);
  // Une fiche enchaînée remplace la précédente : le focus revient en tête de fenêtre.
  useEffect(() => {
    if (ref && dialog.current?.open) dialog.current.querySelector<HTMLElement>(".fiche-close")?.focus();
  }, [ref]);

  const merged: Fiche | null =
    status.state === "ready" && remote ? mergeFiche(status.fiche, preview?.fiche ?? null, preview?.pin) : (preview?.fiche ?? null);
  // Plan unique 20 : le détail médical disparaît à la fin de la reconfirmation, fenêtre ouverte ou non.
  const until = merged?.health && "until" in merged.health ? merged.health.until : null;
  const [expiredAt, setExpiredAt] = useState<string | null>(null);
  useEffect(() => {
    if (!until) return;
    const timer = window.setTimeout(() => setExpiredAt(until), Math.max(0, Date.parse(until) - Date.now()));
    return () => window.clearTimeout(timer);
  }, [until]);
  const expired = until !== null && expiredAt === until;
  const healthLocked = Boolean(merged?.health && ("locked" in merged.health || expired));
  const fiche: Fiche | null =
    merged && healthLocked
      ? { ...merged, facts: merged.facts.filter((f) => !f.sensitive), links: merged.links.filter((l) => !l.sensitive) }
      : merged;

  // Une action qui garde la fenêtre ouverte ne relit la page qu'à sa fermeture : le rafraîchissement du
  // routeur réécrit l'adresse sans `?fiche=` (il ne connaît pas l'entrée ajoutée par la fenêtre), et la
  // fermait aussitôt — le rappel noté ou « 10 validées, 2 en échec » ne restait pas à l'écran.
  const stale = useRef(false);
  const act = useCallback(
    (action: Pick<Extract<FicheAction, { kind: "call" }>, "path" | "method" | "body" | "label" | "notice" | "keepOpen" | "reload">) => {
      let reply: unknown = null;
      const stays = Boolean(ref && (action.reload || action.keepOpen));
      void run(
        async () => {
          reply = await api(action.path, { method: action.method, body: action.body });
        },
        "",
        { refresh: !stays },
      ).then((ok) => {
        if (!ok) return;
        // La réponse peut dire elle-même ce qui s'est passé (« 10 validées, 2 en échec »).
        const said =
          reply && typeof (reply as { notice?: unknown }).notice === "string" ? (reply as { notice: string }).notice : action.notice;
        if (stays) stale.current = true;
        if (action.reload && ref) {
          // Relire la fiche : ce qui reste à faire (les échecs) s'y montre, le bouton reste s'il a encore à faire.
          setCopied({ ref, notice: said });
          setAttempt((n) => n + 1);
        } else if (action.keepOpen && ref) {
          // Une action qui laisse quelque chose à dire (un rappel noté) garde la fiche ouverte, et ne se refait pas d'un second clic.
          setDone({ ref, labels: [...(done?.ref === ref ? done.labels : []), action.label], notice: said });
        } else closeFiche();
      });
    },
    [run, ref, done],
  );
  useEffect(() => {
    if (open || !stale.current) return;
    stale.current = false;
    router.refresh();
  }, [open, router]);
  const draft = drafting?.ref === ref ? drafting : null;
  const doneHere = done?.ref === ref ? done : null;
  const choice = choosing?.ref === ref ? choosing : null;
  const confirm = confirming?.ref === ref ? confirming.action : null;
  const copiedHere = copied?.ref === ref ? copied.notice : null;
  const copyText = async (action: Extract<FicheAction, { kind: "copy" }>) => {
    if (!ref) return;
    try {
      await navigator.clipboard.writeText(action.text);
      setCopied({ ref, notice: action.notice });
    } catch {
      setCopied({ ref, notice: `Copie impossible ici : recopie ${action.text} à la main.` });
    }
  };
  const copy = async () => {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft.text);
      setDrafting({ ...draft, copied: "Texte copié. Rien n'est parti." });
    } catch {
      setDrafting({ ...draft, copied: "Copie impossible ici : sélectionne le texte à la main." });
    }
  };

  const button = (action: FicheAction, primary: boolean) => {
    const className = primary ? "btn primary" : "btn";
    if (doneHere?.labels.includes(action.label)) return null;
    if (action.kind === "draft")
      return (
        <button
          type="button"
          className={className}
          onClick={() => ref && setDrafting({ ref, text: action.text, hint: action.hint, copied: "" })}
        >
          {action.label}
        </button>
      );
    if (action.kind === "call")
      return (
        <button type="button" className={className} disabled={busy} onClick={() => act(action)}>
          {action.label}
        </button>
      );
    if (action.kind === "copy")
      return (
        <button type="button" className={className} onClick={() => void copyText(action)}>
          {action.label}
        </button>
      );
    if (action.kind === "confirm")
      return (
        <button type="button" className={className} disabled={busy} onClick={() => ref && setConfirming({ ref, action })}>
          {action.label}
        </button>
      );
    if (action.kind === "date")
      return (
        <button type="button" className={className} onClick={() => ref && setChoosing({ ref, action, value: action.value })}>
          {action.label}
        </button>
      );
    return action.external ? (
      <a className={className} href={action.href} target="_blank" rel="noreferrer noopener">
        {action.label}
        <span className="sr"> (nouvel onglet)</span>
      </a>
    ) : (
      <Link className={className} href={action.href}>
        {action.label}
      </Link>
    );
  };

  return (
    <dialog
      ref={dialog}
      className="sheet fiche"
      aria-labelledby="fiche-title"
      aria-busy={status.state === "loading" || undefined}
      onCancel={(event) => {
        // Échap : c'est l'adresse qui ferme, pour que « précédent » et l'historique restent justes.
        event.preventDefault();
        closeFiche();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) closeFiche();
      }}
    >
      {open && (
        <div className="sheet-body fiche-body">
          <header className="fiche-head">
            <div className="fiche-heading">
              {fiche && <span className="fiche-tag">{fiche.tag}</span>}
              <h2 id="fiche-title">
                {/* Recette du plan 45 : une fiche gérée ailleurs (un voyage, depuis Aujourd'hui) ou sortie du fil restait « Chargement… ». */}
                {fiche?.title ??
                  (elsewhere
                    ? "Fiche gérée ailleurs"
                    : !remote
                      ? "Fiche introuvable"
                      : status.state === "error"
                        ? "Fiche indisponible"
                        : "Chargement…")}
              </h2>
              {fiche?.when && <p className="fiche-when">{fiche.when}</p>}
            </div>
            <button type="button" className="fiche-close" aria-label="Fermer" onClick={closeFiche}>
              <span aria-hidden="true">×</span>
            </button>
          </header>

          {status.state === "loading" && (
            <p className="tiny soft" role="status">
              Lecture de la fiche…
            </p>
          )}
          {status.state === "error" && (
            <div className="fiche-error" role="alert">
              <p>
                {status.locked
                  ? `Verrouillé. ${status.message}`
                  : status.missing
                    ? "Cet élément n'existe plus : il a été supprimé ou rangé ailleurs."
                    : `La fiche n'a pas pu être relue. ${status.message}`}
              </p>
              {!status.locked && !status.missing && (
                <button type="button" className="btn small" onClick={() => setAttempt((n) => n + 1)}>
                  Réessayer
                </button>
              )}
            </div>
          )}
          {elsewhere ? (
            <p className="fiche-error">
              Cette fiche ne se gère pas d&apos;ici.{" "}
              <Link className="btn small" href={elsewhere.href}>
                {elsewhere.label}
              </Link>
            </p>
          ) : (
            !fiche && !remote && <p className="fiche-error">Cette ligne n&apos;est plus dans le fil d&apos;aujourd&apos;hui.</p>
          )}

          {fiche && fiche.facts.length > 0 && (
            <dl className="fiche-facts">
              {fiche.facts.map((f) => (
                <div key={f.label}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {healthLocked && (
            <div className="fiche-locked">
              <p className="tiny">
                {expired
                  ? "Détail médical masqué : la reconfirmation de 30 minutes a expiré."
                  : "Le détail médical s'affiche après une reconfirmation de moins de 30 minutes."}
              </p>
              <ReconfirmIdentity label="Déverrouiller" onDone={() => setAttempt((n) => n + 1)} />
            </div>
          )}
          {fiche && fiche.links.length > 0 && (
            <nav className="fiche-links" aria-labelledby="fiche-links-title">
              <p id="fiche-links-title" className="fiche-links-title">
                Lié dans SYLAS
              </p>
              <ul>
                {fiche.links.map((l) => (
                  <li key={l.href ?? l.fiche ?? l.label}>
                    {l.call ? (
                      <button
                        type="button"
                        className="fiche-link"
                        disabled={busy}
                        onClick={() => act({ ...l.call!, label: l.label, notice: "C'est fait.", reload: true })}
                      >
                        <span>
                          <span className="fiche-link-kind">{l.kind} · </span>
                          {l.label}
                        </span>
                        <span className="fiche-chevron" aria-hidden="true">
                          +
                        </span>
                      </button>
                    ) : l.fiche ? (
                      <button type="button" className="fiche-link" onClick={() => openFiche(l.fiche)}>
                        <span>
                          <span className="fiche-link-kind">{l.kind} · </span>
                          {l.label}
                        </span>
                        <span className="fiche-chevron" aria-hidden="true">
                          ›
                        </span>
                      </button>
                    ) : (
                      <Link className="fiche-link" href={l.href!}>
                        <span>
                          <span className="fiche-link-kind">{l.kind} · </span>
                          {l.label}
                        </span>
                        <span className="fiche-chevron" aria-hidden="true">
                          ›
                        </span>
                      </Link>
                    )}
                  </li>
                ))}
              </ul>
            </nav>
          )}
          <Feedback error={error} code={errorCode} notice={doneHere?.notice} />
          {copiedHere && (
            <p className="tiny" role="status">
              {copiedHere}
            </p>
          )}
          {confirm ? (
            <div className="fiche-draft" role="group" aria-labelledby="fiche-scope-title">
              <p id="fiche-scope-title" className="fiche-links-title">
                Avant de confirmer
              </p>
              <ul className="fiche-scope">
                {confirm.scope.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
              <div className="fiche-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={busy}
                  onClick={() => {
                    setConfirming(null);
                    act({ ...confirm, reload: true });
                  }}
                >
                  {confirm.confirmLabel}
                </button>
                <button type="button" className="btn" onClick={() => setConfirming(null)}>
                  Retour à la fiche
                </button>
              </div>
            </div>
          ) : choice ? (
            <form
              className="fiche-draft"
              onSubmit={submitHandler(() => {
                const { action, value } = choice;
                act({ ...action, body: { ...action.body, [action.field]: value } });
              })}
            >
              <label className="field">
                <span>{choice.action.prompt}</span>
                <input
                  className="input"
                  type="date"
                  required
                  min={choice.action.min}
                  value={choice.value}
                  onChange={(e) => setChoosing({ ...choice, value: e.target.value })}
                />
              </label>
              <div className="fiche-actions">
                <button type="submit" className="btn primary" disabled={busy || !choice.value}>
                  {choice.action.label}
                </button>
                <button type="button" className="btn" onClick={() => setChoosing(null)}>
                  Retour à la fiche
                </button>
              </div>
            </form>
          ) : draft ? (
            <div className="fiche-draft">
              <label className="field">
                <span>Message</span>
                <textarea
                  className="input"
                  rows={5}
                  value={draft.text}
                  onChange={(e) => setDrafting({ ...draft, text: e.target.value, copied: "" })}
                />
              </label>
              <p className="tiny soft">{draft.hint}</p>
              <div className="fiche-actions">
                <button type="button" className="btn primary" onClick={() => void copy()}>
                  Copier le texte
                </button>
                <button type="button" className="btn" onClick={() => setDrafting(null)}>
                  Retour à la fiche
                </button>
              </div>
              <p className="tiny" role="status">
                {draft.copied}
              </p>
            </div>
          ) : (
            fiche &&
            (fiche.primary || fiche.secondary) && (
              <footer className="fiche-actions">
                {fiche.primary && button(fiche.primary, true)}
                {fiche.secondary && button(fiche.secondary, !fiche.primary)}
              </footer>
            )
          )}
          {fiche?.unavailable?.length ? (
            <ul className="fiche-unavailable">
              {fiche.unavailable.map((u) => (
                <li key={u.label}>
                  « {u.label} » indisponible : {u.reason}.
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      )}
    </dialog>
  );
}

/** Un bouton qui ouvre une fiche, pour les cartes hors du fil (« À savoir », Voyages…). */
export function FicheButton({
  fiche,
  className,
  label,
  tone,
  children,
}: {
  fiche: string;
  className?: string;
  label?: string;
  /** La teinte d'une échéance (« late », « today ») : le bouton garde la couleur du texte qu'il remplace. */
  tone?: string;
  children: ReactNode;
}) {
  return (
    <button type="button" className={className} data-tone={tone} aria-haspopup="dialog" aria-label={label} onClick={() => openFiche(fiche)}>
      {children}
    </button>
  );
}
