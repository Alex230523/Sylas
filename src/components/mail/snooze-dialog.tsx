"use client";

import { useState } from "react";
import { Dialog } from "../dialog";
import { submitHandler } from "../forms";
import { useAction, Feedback } from "../use-action";
import { api } from "../use-api";
import { zonedTimeToInstant } from "@/lib/time";

/**
 * « Mettre en attente » (V7 M6) : Ce soir, Demain, Ce week-end, Semaine prochaine ou un moment choisi, toujours dans
 * le fuseau des réglages, avec l'instant exact affiché avant de valider. Un moment passé est refusé. La conversation
 * quitte la boîte de réception de SYLAS, reste dans « En attente » et la recherche, puis revient une fois.
 */
export type SnoozeChoiceView = { id: string; label: string; at: string; atLabel: string };

const exact = new Intl.DateTimeFormat("fr-BE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Brussels",
});

export function SnoozeDialog({
  open,
  onClose,
  mailIds,
  count,
  choices,
  current,
}: {
  open: boolean;
  onClose: () => void;
  mailIds: string[];
  /** Le nombre de conversations visées, pour dire la portée. */
  count: number;
  choices: SnoozeChoiceView[];
  /** L'attente en cours, pour la modifier ou l'annuler. */
  current?: string | null;
}) {
  const [choice, setChoice] = useState(choices[0]?.id ?? "autre");
  const [custom, setCustom] = useState("");
  const { busy, error, run } = useAction();
  // L'heure d'ouverture de la fenêtre suffit pour écarter un moment passé ; le serveur revérifie à l'envoi.
  const [openedAt] = useState(() => Date.now());
  const customAt = (() => {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})$/.exec(custom);
    return m ? zonedTimeToInstant(m[1]!, m[2]!) : null;
  })();
  const at = choice === "autre" ? customAt : new Date(choices.find((c) => c.id === choice)?.at ?? NaN);
  const valid = at !== null && !Number.isNaN(at.getTime()) && at.getTime() > openedAt;
  return (
    <Dialog open={open} onClose={onClose} title="Mettre en attente" subtitle={count > 1 ? `${count} conversations` : "Cette conversation"}>
      <form
        className="stack"
        onSubmit={submitHandler(async () => {
          if (!valid || !at) return;
          if (await run(() => api("/api/mails/attente", { body: { mailIds, until: at.toISOString() } }))) onClose();
        })}
      >
        <fieldset className="stack snooze-choices">
          <legend className="sr">Jusqu&apos;à quand</legend>
          {choices.map((c) => (
            <label key={c.id} className="snooze-choice">
              <input type="radio" name="choix" value={c.id} checked={choice === c.id} onChange={() => setChoice(c.id)} />
              <span>
                <strong>{c.label}</strong> <span className="muted">· {c.atLabel}</span>
              </span>
            </label>
          ))}
          <label className="snooze-choice">
            <input type="radio" name="choix" value="autre" checked={choice === "autre"} onChange={() => setChoice("autre")} />
            <span>
              <strong>Autre moment</strong>
            </span>
          </label>
          {choice === "autre" && (
            <label className="field">
              <span>Date et heure (heure de Bruxelles)</span>
              <input className="input" type="datetime-local" value={custom} onChange={(e) => setCustom(e.target.value)} required />
            </label>
          )}
        </fieldset>
        <p role="status" className="tiny">
          {valid && at
            ? `Retour le ${exact.format(at)}.`
            : choice === "autre" && custom
              ? "Ce moment est passé : choisis un moment à venir."
              : "Choisis quand la conversation revient."}
        </p>
        <Feedback error={error} />
        <div className="cluster">
          <button type="submit" className="btn primary" disabled={!valid || busy}>
            Mettre en attente
          </button>
          {current && (
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={async () => {
                if (await run(() => api("/api/mails/attente", { body: { mailIds, until: null } }))) onClose();
              }}
            >
              Lever l&apos;attente
            </button>
          )}
        </div>
      </form>
    </Dialog>
  );
}
