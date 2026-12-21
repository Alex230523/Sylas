"use client";

import { useAction, Feedback } from "../use-action";
import { api } from "../use-api";

/**
 * Les gestes rapides d'une conversation (V7 M6) : Important, Lu / Non lu, Archiver. Sur une ligne de la liste,
 * ils n'ouvrent pas la conversation et ne la marquent pas lue ; dans le lecteur, ils portent sur le fil.
 * Chaque geste est fait dans SYLAS et mis en file pour le fournisseur : l'écran ne dit pas « synchronisé » tant
 * que le fournisseur n'a pas confirmé (le lecteur montre « Synchronisation en attente »).
 */
export function ConversationActions({
  subject,
  latestId,
  starredIds,
  unreadIds,
  inboxIds,
  variant,
}: {
  subject: string;
  latestId: string;
  starredIds: string[];
  unreadIds: string[];
  /** Les mails du fil encore dans la boîte de réception, qu'« Archiver » range chez le fournisseur. */
  inboxIds: string[];
  variant: "row" | "reader";
}) {
  const { busy, error, notice, run } = useAction();
  const starred = starredIds.length > 0;
  const row = variant === "row";
  const label = (verb: string) => (row ? `${verb} : ${subject}` : undefined);
  // Sur une ligne, des pictogrammes : la barre reste compacte et ne cache pas la ligne qu'on veut ouvrir.
  const text = (icon: string, words: string) => (row ? <span aria-hidden="true">{icon}</span> : words);
  const archive = () =>
    run(async () => {
      for (const id of inboxIds) await api(`/api/mails/${id}/archive`, { body: {} });
    }, "Rangement demandé au fournisseur.");
  return (
    <div
      className={variant === "row" ? "conv-actions" : "cluster"}
      role="group"
      aria-label={variant === "row" ? `Actions : ${subject}` : "Actions du fil"}
    >
      <button
        type="button"
        className={row ? "btn small icon-btn" : "btn small"}
        aria-pressed={starred}
        aria-label={label(starred ? "Retirer d'Important" : "Marquer important")}
        title={row ? (starred ? "Retirer d'Important" : "Marquer important") : undefined}
        disabled={busy}
        onClick={() =>
          void run(
            () => api("/api/mails/important", { body: { mailIds: starred ? starredIds : [latestId], starred: !starred } }),
            starred ? "Retiré d'Important." : "Marqué important.",
          )
        }
      >
        {text(starred ? "★" : "☆", starred ? "★ Important" : "☆ Important")}
      </button>
      <button
        type="button"
        className={row ? "btn small icon-btn" : "btn small"}
        aria-label={label(unreadIds.length ? "Marquer lu" : "Marquer non lu")}
        title={row ? (unreadIds.length ? "Marquer lu" : "Marquer non lu") : undefined}
        disabled={busy}
        onClick={() =>
          void run(() =>
            api("/api/mails/lecture", {
              body: unreadIds.length
                ? { mailIds: unreadIds, read: true, origin: "geste" }
                : { mailIds: [latestId], read: false, origin: "geste" },
            }),
          )
        }
      >
        {text(unreadIds.length ? "✓" : "●", unreadIds.length ? "Marquer lu" : "Marquer non lu")}
      </button>
      {inboxIds.length > 0 && (
        <button
          type="button"
          className={row ? "btn small icon-btn" : "btn small"}
          aria-label={label("Archiver")}
          title={row ? "Archiver" : undefined}
          disabled={busy}
          onClick={() => void archive()}
        >
          {text("⤓", "Archiver")}
        </button>
      )}
      {variant === "reader" && <Feedback error={error} notice={notice} />}
      {variant === "row" && error && (
        <span role="alert" className="tiny">
          {error}
        </span>
      )}
    </div>
  );
}
