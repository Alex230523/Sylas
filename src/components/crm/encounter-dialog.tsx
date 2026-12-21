"use client";

import { useState } from "react";
import { Dialog } from "../dialog";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Je l'ai croisé » (Communication V7, C6) : un formulaire court, la personne préremplie. La lecture de la rencontre
 * propose ce que l'agenda établit (rendez-vous de la personne, lieu, autres invités à cocher) et les messages directs
 * de la période, comptés sans être lus. Avant de créer une rencontre, on propose d'en rejoindre une proche déjà notée.
 * Le motif est celui qu'Alex écrit : jamais déduit d'un lieu.
 */
export type EncounterCandidateView = {
  eventId: string;
  occurrenceStart: string;
  end: string;
  title: string;
  location: string | null;
  contextId: string | null;
  allDay: boolean;
  others: { id: string; name: string }[];
};
export type NearbyEncounterView = { id: string; occurredAt: string; place: string | null; reason: string | null; people: string[] };

const pad = (n: number) => String(n).padStart(2, "0");
/** Pour un champ datetime-local : l'heure du navigateur, sans fuseau. */
const localInput = (d: Date) =>
  `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const fmt = new Intl.DateTimeFormat("fr-BE", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function EncounterButton({
  personId,
  personName,
  candidates,
  messages,
  recent,
  projects,
}: {
  personId: string;
  personName: string;
  candidates: EncounterCandidateView[];
  messages: { platform: string; count: number; lastAt: string }[];
  /** Rencontres notées ces deux dernières semaines (toutes personnes) : on en cherche une proche du moment choisi. */
  recent: NearbyEncounterView[];
  projects: { id: string; label: string }[];
}) {
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState("");
  const [place, setPlace] = useState("");
  const [eventKey, setEventKey] = useState("");
  const [contextId, setContextId] = useState("");
  const [others, setOthers] = useState<Set<string>>(() => new Set());
  const [joinChoice, setJoinChoice] = useState<"ask" | "new" | string>("ask");
  const { busy, error, notice, run } = useAction();

  const chosen = candidates.find((c) => `${c.eventId}@${c.occurrenceStart}` === eventKey) ?? null;
  const at = when ? new Date(when) : null;
  const nearby = at ? recent.filter((r) => Math.abs(new Date(r.occurredAt).getTime() - at.getTime()) <= 6 * 3_600_000) : [];

  const pickCandidate = (c: EncounterCandidateView | null) => {
    setEventKey(c ? `${c.eventId}@${c.occurrenceStart}` : "");
    if (!c) return;
    setWhen(localInput(new Date(c.occurrenceStart)));
    setPlace(c.location ?? "");
    if (c.contextId && projects.some((p) => p.id === c.contextId)) setContextId(c.contextId);
    setOthers(new Set());
  };

  const openDialog = () => {
    setWhen(localInput(new Date()));
    setPlace("");
    setContextId("");
    setOthers(new Set());
    setJoinChoice("ask");
    // Une seule correspondance : elle est proposée d'office ; plusieurs : Alex choisit.
    if (candidates.length === 1) pickCandidate(candidates[0]!);
    else setEventKey("");
    setOpen(true);
  };

  return (
    <>
      <button type="button" className="btn small primary" onClick={openDialog}>
        Je l&apos;ai croisé
      </button>
      <Dialog open={open} onClose={() => setOpen(false)} title="Je l'ai croisé" subtitle={personName}>
        <form
          className="stack"
          aria-label={`Noter une rencontre avec ${personName}`}
          onSubmit={submitHandler(async (data) => {
            if (!at) return;
            const join = nearby.length > 0 && joinChoice !== "new" && joinChoice !== "ask" ? joinChoice : null;
            const ok = await run(
              () =>
                api("/api/contacts/rencontres", {
                  body: join
                    ? { personIds: [personId], occurredAt: at.toISOString(), joinEncounterId: join }
                    : {
                        personIds: [personId, ...others],
                        occurredAt: at.toISOString(),
                        approximate: data.get("approximate") === "on",
                        place: place || null,
                        eventId: chosen?.eventId ?? null,
                        occurrenceStart: chosen?.occurrenceStart ?? null,
                        contextId: contextId || null,
                        reason: String(data.get("reason") ?? "") || null,
                        note: String(data.get("note") ?? "") || null,
                        source: chosen ? "agenda" : "manual",
                      },
                }),
              join ? "Ajouté à la rencontre déjà notée." : "Rencontre notée.",
            );
            if (ok) setOpen(false);
          })}
        >
          {(candidates.length > 0 || messages.length > 0) && (
            <section className="encounter-reading" aria-labelledby="lecture-rencontre">
              <h3 id="lecture-rencontre" className="lbl tiny">
                Ce que SYLAS a trouvé
              </h3>
              {candidates.length > 0 && (
                <fieldset className="stack" style={{ gap: 4 }}>
                  <legend className="tiny">
                    D&apos;après l&apos;agenda{candidates.length > 1 ? " — plusieurs rendez-vous correspondent, choisis" : ""} :
                  </legend>
                  {candidates.map((c) => (
                    <label key={`${c.eventId}@${c.occurrenceStart}`} className="participant-check">
                      <input
                        type="radio"
                        name="candidate"
                        checked={eventKey === `${c.eventId}@${c.occurrenceStart}`}
                        onChange={() => pickCandidate(c)}
                      />
                      <span>
                        {c.title} · {fmt.format(new Date(c.occurrenceStart))}
                        {c.location ? ` · ${c.location}` : ""}
                      </span>
                    </label>
                  ))}
                  <label className="participant-check">
                    <input type="radio" name="candidate" checked={eventKey === ""} onChange={() => pickCandidate(null)} />
                    <span>Aucun de ces rendez-vous</span>
                  </label>
                  <p className="tiny muted">Un créneau prévu ne prouve ni la durée réelle ni la présence : vérifie l&apos;heure.</p>
                </fieldset>
              )}
              {messages.length > 0 && (
                <p className="tiny">
                  Messages directs ces deux derniers jours :{" "}
                  {messages.map((m) => `${m.count} sur ${m.platform} (le dernier ${fmt.format(new Date(m.lastAt))})`).join(", ")}. Rien
                  n&apos;a été marqué lu.
                </p>
              )}
            </section>
          )}

          <div className="form-grid">
            <label className="field">
              <span>Date et heure</span>
              <input className="input" type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} required />
            </label>
            <label className="participant-check" style={{ alignSelf: "end" }}>
              <input type="checkbox" name="approximate" />
              <span>Date approximative</span>
            </label>
            <label className="field">
              <span>Lieu (facultatif)</span>
              <input className="input" value={place} onChange={(e) => setPlace(e.target.value)} maxLength={200} />
            </label>
            <label className="field">
              <span>Projet (facultatif)</span>
              <select className="select" value={contextId} onChange={(e) => setContextId(e.target.value)}>
                <option value="">Aucun</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Motif (facultatif)</span>
              <input className="input" name="reason" maxLength={200} placeholder="Ce qui vous a réunis" />
            </label>
          </div>
          {chosen && chosen.others.length > 0 && (
            <fieldset className="stack" style={{ gap: 0 }}>
              <legend className="tiny">Aussi croisés à « {chosen.title} » (rien n&apos;est coché d&apos;office)</legend>
              {chosen.others.map((o) => (
                <label key={o.id} className="participant-check">
                  <input
                    type="checkbox"
                    checked={others.has(o.id)}
                    onChange={(e) =>
                      setOthers((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(o.id);
                        else next.delete(o.id);
                        return next;
                      })
                    }
                  />
                  {o.name}
                </label>
              ))}
            </fieldset>
          )}
          <label className="field">
            <span>Note privée (reste dans SYLAS)</span>
            <textarea className="input" name="note" rows={3} maxLength={2000} />
          </label>

          {nearby.length > 0 && (
            <fieldset className="encounter-nearby stack" style={{ gap: 4 }}>
              <legend className="tiny">Une rencontre est déjà notée à ce moment-là : la rejoindre plutôt que de la dupliquer ?</legend>
              {nearby.map((r) => (
                <label key={r.id} className="participant-check">
                  <input type="radio" name="join" checked={joinChoice === r.id} onChange={() => setJoinChoice(r.id)} />
                  <span>
                    {fmt.format(new Date(r.occurredAt))}
                    {r.place ? ` · ${r.place}` : ""}
                    {r.reason ? ` · ${r.reason}` : ""} · avec {r.people.join(", ")}
                  </span>
                </label>
              ))}
              <label className="participant-check">
                <input type="radio" name="join" checked={joinChoice === "new"} onChange={() => setJoinChoice("new")} />
                <span>Non, c&apos;est une autre rencontre</span>
              </label>
            </fieldset>
          )}
          <Feedback error={error} notice={notice} />
          <div className="cluster">
            <button type="submit" className="btn primary" disabled={busy || !when || (nearby.length > 0 && joinChoice === "ask")}>
              {nearby.length > 0 && joinChoice !== "new" && joinChoice !== "ask" ? "Rejoindre cette rencontre" : "Noter la rencontre"}
            </button>
          </div>
        </form>
      </Dialog>
    </>
  );
}

/** Retirer cette personne d'une rencontre notée (la rencontre disparaît avec sa dernière personne). */
export function RemoveEncounterButton({ encounterId, personId, label }: { encounterId: string; personId: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => {
          if (!window.confirm("Retirer cette personne de la rencontre ?")) return;
          void run(() => api(`/api/contacts/rencontres/${encounterId}/retirer`, { body: { personId } }), "Rencontre retirée.");
        }}
      >
        Retirer<span className="sr"> : {label}</span>
      </button>
      {error && (
        <span role="alert" className="tiny danger">
          {error}
        </span>
      )}
    </>
  );
}
