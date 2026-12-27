"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ConflictSuggestion } from "@/lib/today";
import { formatDay } from "../format";
import { api } from "../use-api";
import { hhmm, overlapsFor } from "../calendar/overlap-prompt";

/** Pourquoi la proposition ne déplace rien elle-même : Alex arrange dans l'agenda. */
const LOCKED: Record<NonNullable<ConflictSuggestion["locked"]>, string> = {
  recurring: "c'est une série récurrente : ses horaires se changent dans Apple Calendar",
  readonly: "leur calendrier est en lecture seule dans SYLAS",
  task: "c'est un créneau de tâche planifiée : déplace la tâche",
  sync: "un envoi vers Apple Calendar est en échec ou en conflit : règle-le d'abord dans Réglages › Agenda",
  "no-slot": "aucun créneau libre entre 8 h et 20 h d'ici dimanche",
};

type Status = { tone: "ok" | "error"; text: string } | null;

/**
 * « SYLAS propose » (plan unique 16) : un créneau précis, montré en pointillés
 * dans la semaine. « Déplacer » relit l'agenda au clic — un rendez-vous a pu
 * arriver depuis l'affichage — puis déplace ; un refus ou une panne ne change
 * rien. « Laisser » sépare deux gestes : ignorer la proposition (le
 * chevauchement reste signalé) ou accepter ce chevauchement (il ne l'est plus).
 */
export function WeekSuggestion({ suggestion }: { suggestion: ConflictSuggestion | null }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  // « Laisser » ne reste déplié que pour la proposition où il a été ouvert.
  const [leavingFor, setLeavingFor] = useState<string | null>(null);
  const [status, setStatus] = useState<Status>(null);
  // Le message survit à la proposition : après « Déplacer » ou « Accepter », elle disparaît souvent au rafraîchissement.
  const feedback = (
    <p role={status?.tone === "error" ? "alert" : "status"} className="tiny" data-tone={status?.tone === "error" ? "critical" : undefined}>
      {status?.text}
    </p>
  );
  if (!suggestion) return <div className="week-suggestion-zone">{feedback}</div>;
  const { move } = suggestion;
  const day = formatDay(suggestion.day);
  const pair = suggestion.firstKey && suggestion.secondKey ? { first: suggestion.firstKey, second: suggestion.secondKey } : null;
  const leaving = leavingFor !== null && leavingFor === suggestion.key;

  async function run(job: () => Promise<string>) {
    setBusy(true);
    setStatus(null);
    try {
      setStatus({ tone: "ok", text: await job() });
      router.refresh();
    } catch (error) {
      setStatus({ tone: "error", text: `${error instanceof Error ? error.message : String(error)} Rien n'a changé.` });
    } finally {
      setBusy(false);
    }
  }

  const moveIt = () =>
    run(async () => {
      if (!move) throw new Error("Rien à déplacer.");
      // Revérifier au clic : la page a pu être affichée avant qu'un rendez-vous n'arrive sur ce créneau.
      const taken = (await overlapsFor(new Date(move.start), new Date(move.end))).filter(
        (b) => !b.key.startsWith(`event:${move.eventId}@`),
      );
      if (taken.length) {
        const first = taken[0]!;
        throw new Error(`Ce créneau n'est plus libre : « ${first.title} » à ${hhmm(first.start)}.`);
      }
      await api(`/api/calendar/events/${move.eventId}`, {
        method: "PATCH",
        body: { startDate: move.date, startTime: move.startTime, endDate: move.date, endTime: move.endTime },
      });
      return `« ${move.title} » est déplacé ${formatDay(move.date)}, ${move.startTime} – ${move.endTime}.`;
    });

  const dismiss = () =>
    run(async () => {
      if (!pair) throw new Error("Proposition sans rendez-vous reconnu.");
      await api("/api/agenda/chevauchements/proposition", { body: pair });
      return "Proposition ignorée : le chevauchement reste signalé dans la semaine.";
    });

  const accept = () =>
    run(async () => {
      if (!pair) throw new Error("Proposition sans rendez-vous reconnu.");
      await api("/api/agenda/chevauchements", { body: pair });
      return "Chevauchement accepté : ces deux rendez-vous ne sont plus signalés.";
    });

  return (
    <div className="week-suggestion-zone">
      <div className="week-suggestion" role="group" aria-label="Proposition de SYLAS">
        <p>
          <b>SYLAS propose</b> : {day}, « {suggestion.first} » et « {suggestion.second} » se chevauchent à {suggestion.at}.{" "}
          {move ? (
            <>
              Déplacer « {move.title} » à{" "}
              <b>
                {formatDay(move.date)}, {move.startTime} – {move.endTime}
              </b>
              {move.date === suggestion.freeDay ? ", journée presque libre" : ""} ?
            </>
          ) : (
            <>Rien à déplacer d&apos;ici : {LOCKED[suggestion.locked ?? "readonly"]}.</>
          )}
        </p>
        <div className="week-suggestion-actions">
          {move && (
            <button type="button" className="btn primary small" disabled={busy} onClick={moveIt}>
              Déplacer
            </button>
          )}
          {pair && (
            <button
              type="button"
              className="btn small"
              disabled={busy}
              aria-expanded={leaving}
              aria-controls="week-suggestion-leave"
              onClick={() => setLeavingFor(leaving ? null : suggestion.key)}
            >
              Laisser
            </button>
          )}
          <Link className="btn small" href={`/agenda?semaine=${suggestion.day}`}>
            Ouvrir l&apos;agenda
          </Link>
        </div>
        {pair && leaving && (
          <div id="week-suggestion-leave" className="week-suggestion-leave" role="group" aria-label="Laisser les deux rendez-vous">
            <button type="button" className="btn small" disabled={busy} onClick={dismiss}>
              Ignorer cette proposition
            </button>
            <button type="button" className="btn small" disabled={busy} onClick={accept}>
              Accepter ce chevauchement
            </button>
            <button type="button" className="btn small" disabled={busy} onClick={() => setLeavingFor(null)}>
              Annuler
            </button>
            <p className="tiny soft">Ignorer garde l&apos;alerte dans la semaine ; accepter la retire pour ces deux rendez-vous-là.</p>
          </div>
        )}
      </div>
      {feedback}
    </div>
  );
}
