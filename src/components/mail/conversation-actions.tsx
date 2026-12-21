"use client";

import { useState } from "react";
import { useAction, Feedback } from "../use-action";
import { api } from "../use-api";
import { SnoozeDialog, type SnoozeChoiceView } from "./snooze-dialog";

/**
 * Les gestes du fil ouvert (V7 M6, M7) : Important, Lu / Non lu, Archiver, Corbeille ou Restaurer, Mettre en
 * attente. Ils passent par la même porte que la liste : faits dans SYLAS tout de suite, partis chez le fournisseur
 * après 20 secondes d'annulation possible. L'écran ne dit pas « synchronisé » tant que le fournisseur n'a pas
 * confirmé (le fil montre « Synchronisation en attente »).
 */
export function ConversationActions({
  latestId,
  mailIds,
  starredIds,
  unreadIds,
  inboxIds,
  inTrash,
  snooze,
  snoozeChoices,
}: {
  latestId: string;
  mailIds: string[];
  starredIds: string[];
  unreadIds: string[];
  inboxIds: string[];
  inTrash: boolean;
  snooze: string | null;
  snoozeChoices: SnoozeChoiceView[];
}) {
  const { busy, error, notice, run } = useAction();
  const [snoozing, setSnoozing] = useState(false);
  const starred = starredIds.length > 0;
  const act = (action: string, ids: string[]) => void run(() => api("/api/mails/gerer", { body: { mailIds: ids, action } }));
  return (
    <div className="cluster" role="group" aria-label="Actions du fil">
      <button
        type="button"
        className="btn small"
        aria-pressed={starred}
        disabled={busy}
        onClick={() => act(starred ? "unstar" : "star", starred ? starredIds : [latestId])}
      >
        {starred ? "★ Important" : "☆ Important"}
      </button>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => (unreadIds.length ? act("read", unreadIds) : act("unread", [latestId]))}
      >
        {unreadIds.length ? "Marquer lu" : "Marquer non lu"}
      </button>
      {inboxIds.length > 0 && (
        <button type="button" className="btn small" disabled={busy} onClick={() => act("archive", inboxIds)}>
          Archiver
        </button>
      )}
      {inTrash ? (
        <button type="button" className="btn small" disabled={busy} onClick={() => act("restore", mailIds)}>
          Restaurer
        </button>
      ) : (
        <button type="button" className="btn small" disabled={busy} onClick={() => act("trash", mailIds)}>
          Corbeille
        </button>
      )}
      <button type="button" className="btn small" onClick={() => setSnoozing(true)}>
        {snooze ? "En attente…" : "Mettre en attente…"}
      </button>
      <Feedback error={error} notice={notice} />
      {snoozing && (
        <SnoozeDialog open onClose={() => setSnoozing(false)} mailIds={mailIds} count={1} choices={snoozeChoices} current={snooze} />
      )}
    </div>
  );
}
