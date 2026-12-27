"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Mails › Mails anciens (demande d'Alex du 27/12/2026) : l'âge au-delà duquel un mail n'est plus proposé
 * dans Aujourd'hui ni trié par l'IA, et le ménage qui marque traités les mails plus vieux, avec son annulation.
 */
export function OldMails({
  days,
  count,
  oldest,
  lastCleanup,
}: {
  days: number;
  count: number;
  /** Le jour du plus ancien mail à traiter, déjà mis en forme. */
  oldest: string | null;
  lastCleanup: { at: string; mails: number; days: number } | null;
}) {
  const { busy, error, errorCode, notice, run } = useAction();
  const plural = (n: number) => `${n} mail${n > 1 ? "s" : ""}`;
  return (
    <div className="stack" style={{ gap: 12 }}>
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        aria-label="Limite d'âge des mails"
        onSubmit={submitHandler(async (data) => {
          await run(() => api("/api/mails/anciens", { method: "PUT", body: { days: Number(data.get("days")) } }), "Limite enregistrée.");
        })}
      >
        <label className="field">
          <span>Ne plus proposer un mail après (jours)</span>
          <input className="input mono" type="number" name="days" min={30} max={3650} step={1} required defaultValue={days} />
        </label>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer
        </button>
      </form>
      <p className="tiny soft" style={{ margin: 0 }}>
        Passé cet âge, un mail de la boîte de réception n&apos;apparaît plus dans « À traiter » d&apos;Aujourd&apos;hui ni dans la
        préparation d&apos;un rendez-vous, et l&apos;IA ne le trie plus. Il reste dans Mails, où rien ne change. De 30 à 3 650 jours.
      </p>
      <div className="stack" style={{ gap: 6 }}>
        <p style={{ margin: 0 }} data-old-mails={count}>
          {count === 0
            ? `Aucun mail à traiter n'a plus de ${days} jours.`
            : `${plural(count)} à traiter ${count > 1 ? "ont" : "a"} plus de ${days} jours${oldest ? ` (le plus ancien : ${oldest})` : ""}.`}
        </p>
        {count > 0 && (
          <div>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                if (!window.confirm(`Marquer traités ${plural(count)} de plus de ${days} jours ? Rien ne bouge chez Gmail ni Outlook.`))
                  return;
                void run(() => api("/api/mails/anciens", { body: {} }), "Ménage fait.");
              }}
            >
              Marquer traités les {plural(count)} de plus de {days} jours
            </button>
          </div>
        )}
        {lastCleanup && (
          <p className="tiny" style={{ margin: 0 }}>
            Dernier ménage : {plural(lastCleanup.mails)} de plus de {lastCleanup.days} jours, le {lastCleanup.at}.{" "}
            <button
              type="button"
              className="btn small"
              disabled={busy}
              onClick={() => void run(() => api("/api/mails/anciens", { method: "DELETE" }), "Ménage annulé.")}
            >
              Annuler ce ménage
            </button>
          </p>
        )}
        <p className="tiny soft" style={{ margin: 0 }}>
          Le ménage marque ces mails « traités » dans SYLAS seulement : ils ne sont ni archivés ni supprimés, et restent dans leur boîte.
          Annuler remet à traiter les mails de ce ménage, et eux seuls.
        </p>
      </div>
      <Feedback error={error} notice={notice} code={errorCode} />
    </div>
  );
}
