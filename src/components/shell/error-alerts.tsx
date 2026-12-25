"use client";

import { useEffect, useState } from "react";
import { errorKind, shouldAutoReload } from "./error-kind";

const RELOADED_AT = "sylas:rechargement-auto";
/** Un clic sur un lien de SYLAS juste avant l'erreur : c'est là qu'Alex voulait aller. */
const CLICK_WINDOW_MS = 4_000;

type Notice = { tone: "critical" | "warning" | "info"; text: string; reload: boolean };

/** Alex a-t-il une saisie en cours qu'un rechargement effacerait ? */
function isEditing(): boolean {
  if (document.querySelector("[contenteditable='true']:focus, [contenteditable='']:focus")) return true;
  for (const el of document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>("textarea, input")) {
    if (el instanceof HTMLInputElement && !["text", "search", "email", "url", "tel", "number", "date", "time", ""].includes(el.type))
      continue;
    if (el.value !== el.defaultValue) return true;
  }
  return false;
}

function lastReloadAt(): number | null {
  try {
    const value = Number(window.sessionStorage.getItem(RELOADED_AT));
    return Number.isFinite(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

/**
 * Le filet de sécurité de l'interface : une erreur qu'aucun écran n'a attrapée (un clic qui lève, une promesse
 * rejetée) s'affiche ici au lieu de laisser un bouton « sans effet ». Le détail technique n'est jamais envoyé
 * nulle part.
 *
 * Après une mise à jour de SYLAS, les pages déjà ouvertes demandent des morceaux de code qui n'existent plus :
 * c'était la fenêtre rouge « recharge la page » à chaque déploiement. La page se recharge maintenant toute
 * seule (vers le lien qu'Alex venait de cliquer, s'il y en a un), sauf s'il est en train d'écrire.
 */
export function ErrorAlerts() {
  const [notice, setNotice] = useState<Notice | null>(null);

  useEffect(() => {
    let clicked: { href: string; at: number } | null = null;
    const onClick = (event: MouseEvent) => {
      const link = event.target instanceof Element ? event.target.closest<HTMLAnchorElement>("a[href^='/']") : null;
      if (link && !link.target && !link.hasAttribute("download")) clicked = { href: link.getAttribute("href")!, at: Date.now() };
    };

    const show = (reason: unknown) => {
      const text = reason instanceof Error ? `${reason.name} ${reason.message}` : String(reason ?? "");
      const kind = errorKind(text);
      if (kind === "ignore") return;
      if (kind === "stale") {
        if (shouldAutoReload({ editing: isEditing(), lastReloadAt: lastReloadAt(), now: Date.now() })) {
          try {
            window.sessionStorage.setItem(RELOADED_AT, String(Date.now()));
          } catch {
            // Sans stockage de session, on ne saurait pas éviter une boucle : on demande plutôt à Alex.
            return setNotice({ tone: "info", text: "SYLAS a été mis à jour : recharge la page pour continuer.", reload: true });
          }
          const target = clicked && Date.now() - clicked.at < CLICK_WINDOW_MS ? clicked.href : null;
          if (target) window.location.assign(target);
          else window.location.reload();
          return;
        }
        return setNotice({
          tone: "info",
          text: "SYLAS a été mis à jour. Termine ce que tu écris, enregistre, puis recharge la page.",
          reload: true,
        });
      }
      if (kind === "network") {
        return setNotice({ tone: "warning", text: "La connexion à SYLAS a coupé un instant. Réessaie ; rien n'est perdu.", reload: false });
      }
      const detail = reason instanceof Error && reason.message ? ` (${reason.message.slice(0, 160)})` : "";
      setNotice({
        tone: "critical",
        text: `Quelque chose n'a pas marché${detail}. Réessaie ; si le bouton ne répond plus, recharge la page.`,
        reload: true,
      });
    };
    const onError = (event: ErrorEvent) => show(event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => show(event.reason);
    document.addEventListener("click", onClick, true);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      document.removeEventListener("click", onClick, true);
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  if (!notice) return null;
  return (
    <div
      className="error-toast alert"
      data-tone={notice.tone === "info" ? undefined : notice.tone}
      data-kind={notice.tone}
      role={notice.tone === "critical" ? "alert" : "status"}
    >
      <p>{notice.text}</p>
      <div className="cluster">
        {notice.reload && (
          <button type="button" className="btn small" onClick={() => window.location.reload()}>
            Recharger la page
          </button>
        )}
        <button type="button" className="btn small" onClick={() => setNotice(null)}>
          Fermer
        </button>
      </div>
    </div>
  );
}
