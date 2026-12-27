"use client";

import Link from "@/components/link";
import { useState } from "react";
import type { ChangeEvent, ProgramChange } from "@/domains/engagements/changes";
import { Dialog } from "../dialog";
import { formatDateTime, formatDay } from "../format";
import { submitHandler } from "../forms";
import { Tag } from "../hud";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./engagements.module.css";

/**
 * Changements de programme (V7 MSG9, étape 12C) : l'événement, l'ancienne et la nouvelle valeur, le message source, puis
 * Voir, Modifier ou Ignorer. L'agenda ne change qu'au bouton de la fenêtre.
 */
const STAGE = { proposition: "Proposition", rectification: "Rectification", decision: "Décision" } as const;

export function ProgramChanges({ items }: { items: ProgramChange[] }) {
  return (
    <ul className={styles.list}>
      {items.map((c) => (
        <Change key={`${c.key}/${c.entryId}`} change={c} />
      ))}
    </ul>
  );
}

function Change({ change: c }: { change: ProgramChange }) {
  const { busy, error, run } = useAction();
  const [chosen, setChosen] = useState<string | null>(c.events.length === 1 ? c.events[0]!.id : null);
  const [editing, setEditing] = useState(false);
  const event = c.events.find((e) => e.id === chosen) ?? null;
  const name = event?.title ?? "un événement";
  const answer = (body: object) => run(() => api("/api/engagements/changement", { body: { entryId: c.entryId, ...body } }));
  return (
    <li className={styles.item}>
      <h3 className={styles.title}>{event ? event.title : "Quel événement ?"}</h3>
      <p className={styles.line}>
        <Tag kind="status" tone={c.stage === "proposition" ? undefined : "warning"}>
          {c.cancelled && c.stage === "rectification" ? "Annulation" : STAGE[c.stage]}
        </Tag>
        <span className="soft">
          {c.threadTitle} · {c.platform}
        </span>
      </p>
      {c.events.length > 1 && (
        <fieldset className={styles.choices}>
          <legend className="tiny">Plusieurs événements correspondent</legend>
          {c.events.map((e) => (
            <label key={e.id} className="snooze-choice">
              <input type="radio" name={`event-${c.key}`} checked={chosen === e.id} onChange={() => setChosen(e.id)} />
              <span>
                {e.title}, {formatDay(e.date)}
                {e.time && ` à ${e.time}`}
              </span>
            </label>
          ))}
        </fieldset>
      )}
      {event && <Values change={c} event={event} />}
      <details>
        <summary className="tiny">{c.steps.length > 1 ? `Voir les ${c.steps.length} messages` : "Voir le message"}</summary>
        <ol className={styles.sources}>
          {c.steps.map((s) => (
            <li key={s.entryId} className="tiny">
              <Link href={s.href}>
                {s.author}, {formatDateTime(s.at)}
              </Link>
              <span> « {s.text} »</span>
            </li>
          ))}
        </ol>
      </details>
      <div className="cluster">
        {event?.writable && (
          <button type="button" className="btn small primary" disabled={busy} onClick={() => setEditing(true)}>
            {c.cancelled ? "Retirer de l'agenda…" : "Modifier l'agenda…"}
            <span className="sr"> : {name}</span>
          </button>
        )}
        {event && (
          <Link className="btn small" href={`/elements/${event.id}`}>
            Voir<span className="sr"> : {name}</span>
          </Link>
        )}
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void answer({ answer: "ignored", eventId: chosen ?? c.events[0]!.id })}
        >
          Ignorer<span className="sr"> ce changement : {name}</span>
        </button>
        {event && !event.writable && <span className="tiny muted">Agenda en lecture seule : change-le dans son application.</span>}
      </div>
      {!editing && <Feedback error={error} />}
      {editing && event && (
        <Dialog
          open
          onClose={() => setEditing(false)}
          title={c.cancelled ? "Retirer de l'agenda" : "Modifier l'agenda"}
          subtitle={`${event.title} · ${event.calendarName}`}
        >
          <form
            className="stack"
            onSubmit={submitHandler(async (data) => {
              const value = (key: string) => String(data.get(key) ?? "").trim();
              const ok = await answer({
                answer: "applied",
                eventId: event.id,
                occurrence: event.occurrence,
                version: event.version,
                ...(c.cancelled
                  ? { cancel: true }
                  : {
                      ...(event.recurring ? {} : { date: value("date") || event.date, time: value("time") || null }),
                      location: value("location") || null,
                    }),
                seriesSeen: data.get("series") === "on",
                guestsSeen: data.get("guests") === "on",
              });
              if (ok) setEditing(false);
            })}
          >
            {c.cancelled ? (
              <p>
                {event.recurring
                  ? `Seule la date du ${formatDay(event.date)} est retirée ; les autres restent.`
                  : `L'événement du ${formatDay(event.date)} est supprimé de l'agenda.`}
              </p>
            ) : (
              <>
                {event.recurring ? (
                  <p>Série répétée : ses horaires se changent dans Apple Calendar. Ici, seulement le lieu.</p>
                ) : (
                  <div className={styles.fields}>
                    <label className="field">
                      <span>Jour</span>
                      <input className="input" type="date" name="date" defaultValue={c.date ?? event.date} required />
                    </label>
                    <label className="field">
                      <span>Début</span>
                      <input
                        className="input"
                        type="time"
                        name="time"
                        defaultValue={c.time ?? event.time ?? ""}
                        required={event.time !== null}
                      />
                    </label>
                  </div>
                )}
                <label className="field">
                  <span>Lieu</span>
                  <input className="input" name="location" defaultValue={c.place ?? event.location ?? ""} maxLength={500} />
                </label>
                {!event.recurring && <p className="tiny soft">La durée ne change pas.</p>}
                {event.recurring && (
                  <label className="snooze-choice">
                    <input type="checkbox" name="series" required />
                    <span>Changer le lieu pour toutes les dates</span>
                  </label>
                )}
              </>
            )}
            {event.invited > 0 && (
              <label className="snooze-choice">
                <input type="checkbox" name="guests" required />
                <span>
                  {event.invited} {event.invited > 1 ? "personnes invitées" : "personne invitée"} : iCloud peut leur annoncer ce changement
                </span>
              </label>
            )}
            <Feedback error={error} />
            <div className="cluster">
              <button type="submit" className={`btn ${c.cancelled ? "danger" : "primary"}`} disabled={busy}>
                {c.cancelled ? "Retirer de l'agenda" : "Changer l'agenda"}
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </li>
  );
}

function Values({ change: c, event: e }: { change: ProgramChange; event: ChangeEvent }) {
  const rows: [string, string, string][] = [];
  if (!c.cancelled) {
    if (c.date && c.date !== e.date) rows.push(["Jour", formatDay(e.date), formatDay(c.date)]);
    if (c.time && c.time !== e.time) rows.push(["Début", e.time ?? "journée entière", c.time]);
    if (c.place && c.place !== e.location) rows.push(["Lieu", e.location ?? "aucun", c.place]);
    if (c.vague) rows.push(["Jour", formatDay(e.date), `« ${c.vague} », à préciser`]);
  }
  return (
    <div>
      <p className="tiny soft">
        À l&apos;agenda : {formatDay(e.date)}
        {e.time && ` à ${e.time}`}
        {e.location && `, ${e.location}`}
        {e.recurring && " (série répétée)"}
      </p>
      {c.cancelled && <p>Annoncé comme annulé.</p>}
      {rows.length > 0 && (
        <dl className={styles.values}>
          {rows.map(([label, before, after]) => (
            <div key={label + after}>
              <dt>{label}</dt>
              <dd>
                <s>
                  <span className="sr">avant : </span>
                  {before}
                </s>{" "}
                <span aria-hidden="true">→</span> <strong>{after}</strong>
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}
