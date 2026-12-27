"use client";

import Link from "@/components/link";
import { useEffect, useState } from "react";
import { Tag } from "../hud";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * La section Participants d'une occurrence (Communication V7, C8). Trois informations indépendantes par
 * personne : la réponse à l'invitation, la présence effective et la rencontre. Rien n'est envoyé : ni invitation,
 * ni réponse, ni destinataire au calendrier. Une invitation acceptée n'est jamais une présence, et une présence
 * n'est une rencontre que si Alex dit avoir croisé la personne sur place.
 */
export type ParticipantView = {
  key: string;
  personId: string | null;
  mentionId: string | null;
  label: string;
  invitation: "none" | "invited" | "accepted" | "declined" | "tentative" | "no_reply";
  presence: "unknown" | "suggested" | "onsite" | "remote" | "absent";
  met: "unknown" | "met" | "not_met";
  stored: boolean;
  origin: "stored" | "calendar" | "linked";
  probable: boolean;
};

const INVITATION_LABELS: Record<ParticipantView["invitation"], string> = {
  none: "Pas d'invitation",
  invited: "Invité",
  accepted: "Accepté",
  declined: "Refusé",
  tentative: "Peut-être",
  no_reply: "Sans réponse",
};
const PRESENCE_LABELS: Record<ParticipantView["presence"], string> = {
  unknown: "Inconnue",
  suggested: "Suggérée",
  onsite: "Présent sur place",
  remote: "Présent à distance",
  absent: "Absent",
};
const MET_LABELS: Record<ParticipantView["met"], string> = { unknown: "Inconnue", met: "Croisé", not_met: "Pas croisé" };
const ORIGIN_LABELS: Record<ParticipantView["origin"], string> = {
  stored: "Consigné",
  calendar: "Invité dans le calendrier",
  linked: "Relié dans SYLAS",
};

type Result = { id: string; title: string };

export function EventParticipants({
  eventId,
  occurrenceStart,
  occurrenceLabel,
  occurrences,
  past,
  cancelled,
  video,
  large,
  rows,
  outside,
}: {
  eventId: string;
  occurrenceStart: string;
  occurrenceLabel: string;
  /** Une série : les occurrences proposées, chacune la sienne (jamais toute la série). */
  occurrences: { start: string; label: string }[];
  past: boolean;
  cancelled: boolean;
  video: boolean;
  large: boolean;
  rows: ParticipantView[];
  outside: string[];
}) {
  const { busy, error, notice, run } = useAction();
  const probable = rows.filter((r) => r.probable && r.personId);
  const [checked, setChecked] = useState<Set<string>>(() => new Set(probable.map((r) => r.personId!)));
  const [metToo, setMetToo] = useState(false);

  const save = (row: ParticipantView, patch: Partial<Pick<ParticipantView, "invitation" | "presence" | "met">>) =>
    run(
      () =>
        api(`/api/agenda/evenements/${eventId}/participants`, {
          body: {
            occurrenceStart,
            ...(row.personId ? { personId: row.personId } : { mentionId: row.mentionId }),
            // Une personne proposée par le calendrier garde la réponse qu'il affiche ; rien n'est renvoyé au calendrier.
            ...(!row.stored && row.invitation !== "none" ? { invitation: row.invitation, source: "calendar" } : {}),
            ...patch,
          },
        }),
      `${row.label} : enregistré.`,
    );

  const confirm = (presence: "onsite" | "remote" | "absent") =>
    run(
      () =>
        api(`/api/agenda/evenements/${eventId}/participants/releve`, {
          body: { occurrenceStart, personIds: [...checked], presence, met: presence === "onsite" && metToo },
        }),
      `${checked.size} présence${checked.size > 1 ? "s" : ""} relevée${checked.size > 1 ? "s" : ""}.`,
    );

  return (
    <div className="stack participants">
      <p className="tiny muted" style={{ margin: 0 }}>
        {occurrenceLabel}. Consigner une personne ne lui envoie rien et ne change pas l&apos;invitation du calendrier.
      </p>
      {occurrences.length > 1 && (
        <nav className="cluster" aria-label="Occurrence de la série">
          {occurrences.map((o) => (
            <Link
              key={o.start}
              className="btn small"
              href={`/agenda/evenements/${eventId}?occurrence=${encodeURIComponent(o.start)}#participants`}
              aria-current={o.start === occurrenceStart ? "page" : undefined}
            >
              {o.label}
            </Link>
          ))}
        </nav>
      )}
      {cancelled && (
        <p className="tiny" role="note">
          Événement annulé : on peut y noter une absence, pas une présence.
        </p>
      )}
      {video && <p className="tiny">Appel vidéo : une présence y est « à distance », et un appel n&apos;est pas une rencontre.</p>}
      {large && (
        <p className="tiny">
          Grand événement : être au même endroit ne veut pas dire s&apos;être croisés. « Croisé » se confirme personne par personne.
        </p>
      )}

      {rows.length === 0 ? (
        <p className="muted">Personne n&apos;est invité, relié ni consigné pour cette occurrence.</p>
      ) : (
        <div className="table-wrap">
          <table className="table participants-table">
            <caption className="sr">Participants de l&apos;occurrence</caption>
            <thead>
              <tr>
                <th scope="col">Personne</th>
                <th scope="col">Réponse à l&apos;invitation</th>
                <th scope="col">Présence effective</th>
                <th scope="col">Rencontre</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key}>
                  <th scope="row">
                    {row.personId ? <Link href={`/contacts/${row.personId}`}>{row.label}</Link> : row.label}
                    <span className="tiny muted participant-origin">
                      {ORIGIN_LABELS[row.origin]}
                      {row.probable ? " · à confirmer" : ""}
                    </span>
                  </th>
                  <td>
                    <select
                      className="select"
                      aria-label={`Réponse à l'invitation — ${row.label}`}
                      value={row.invitation}
                      disabled={busy}
                      onChange={(e) => void save(row, { invitation: e.target.value as ParticipantView["invitation"] })}
                    >
                      {Object.entries(INVITATION_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td>
                    <select
                      className="select"
                      aria-label={`Présence effective — ${row.label}`}
                      value={row.presence}
                      disabled={busy}
                      onChange={(e) => void save(row, { presence: e.target.value as ParticipantView["presence"] })}
                    >
                      {Object.entries(PRESENCE_LABELS)
                        .filter(([value]) => !cancelled || value === "unknown" || value === "absent" || value === row.presence)
                        .map(([value, label]) => (
                          <option key={value} value={value}>
                            {label}
                          </option>
                        ))}
                    </select>
                  </td>
                  <td>
                    <select
                      className="select"
                      aria-label={`Rencontre — ${row.label}`}
                      value={row.met}
                      // Croiser quelqu'un suppose d'avoir été sur place : un appel vidéo reste un échange à distance.
                      disabled={busy || row.presence !== "onsite"}
                      aria-describedby={row.presence !== "onsite" ? `rencontre-aide-${eventId}` : undefined}
                      onChange={(e) => void save(row, { met: e.target.value as ParticipantView["met"] })}
                    >
                      {Object.entries(MET_LABELS).map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <p id={`rencontre-aide-${eventId}`} className="tiny muted">
            La rencontre se choisit une fois la personne présente sur place.
          </p>
        </div>
      )}
      {outside.length > 0 && (
        <p className="tiny muted">Invités hors carnet : {outside.join(", ")}. Aucune fiche n&apos;est créée pour eux.</p>
      )}

      {past && probable.length > 0 && (
        <section className="participants-confirm" aria-labelledby={`releve-${eventId}`}>
          <h3 id={`releve-${eventId}`} className="lbl tiny">
            À confirmer après l&apos;événement
          </h3>
          <p className="tiny muted">
            Une invitation acceptée ne prouve pas la présence. Décoche les exceptions, puis choisis ce qui s&apos;est passé.
          </p>
          <ul className="list">
            {probable.map((row) => (
              <li key={row.key}>
                <label className="participant-check">
                  <input
                    type="checkbox"
                    checked={checked.has(row.personId!)}
                    onChange={(e) =>
                      setChecked((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(row.personId!);
                        else next.delete(row.personId!);
                        return next;
                      })
                    }
                  />
                  {row.label}
                  <span className="tiny muted"> · {INVITATION_LABELS[row.invitation]}</span>
                </label>
              </li>
            ))}
          </ul>
          {!large && !video && !cancelled && (
            <label className="participant-check">
              <input type="checkbox" checked={metToo} onChange={(e) => setMetToo(e.target.checked)} />
              Je les ai aussi croisés sur place
            </label>
          )}
          <div className="cluster">
            {!cancelled && (
              <button
                type="button"
                className={"btn small" + (video ? "" : " primary")}
                disabled={busy || checked.size === 0}
                onClick={() => void confirm("onsite")}
              >
                Présents sur place
              </button>
            )}
            {!cancelled && (
              <button
                type="button"
                className={"btn small" + (video ? " primary" : "")}
                disabled={busy || checked.size === 0}
                onClick={() => void confirm("remote")}
              >
                Présents à distance
              </button>
            )}
            <button type="button" className="btn small" disabled={busy || checked.size === 0} onClick={() => void confirm("absent")}>
              Absents
            </button>
          </div>
        </section>
      )}

      <AddParticipant
        eventId={eventId}
        occurrenceStart={occurrenceStart}
        exclude={rows.map((r) => r.personId).filter(Boolean) as string[]}
      />
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** Consigner une personne du carnet sans l'inviter : invité de dernière minute, personne croisée sur place… */
function AddParticipant({ eventId, occurrenceStart, exclude }: { eventId: string; occurrenceStart: string; exclude: string[] }) {
  const { busy, error, notice, run } = useAction();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [chosen, setChosen] = useState<Result | null>(null);

  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || chosen) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}&kind=person`, { signal: controller.signal, cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((data: { results: Result[] }) => setResults(data.results.filter((r) => !exclude.includes(r.id)).slice(0, 8)))
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, chosen, exclude]);

  return (
    <form
      className="stack"
      aria-label="Ajouter un participant"
      onSubmit={submitHandler(async (data) => {
        if (!chosen) return;
        const presence = String(data.get("presence") || "unknown");
        const ok = await run(
          () =>
            api(`/api/agenda/evenements/${eventId}/participants`, {
              body: { occurrenceStart, personId: chosen.id, ...(presence !== "unknown" ? { presence } : {}) },
            }),
          `${chosen.title} : ajouté, sans invitation.`,
        );
        if (ok) {
          setChosen(null);
          setQuery("");
          setResults([]);
        }
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Ajouter une personne (sans l&apos;inviter)</span>
          <input
            className="input"
            value={chosen ? chosen.title : query}
            onChange={(e) => {
              setChosen(null);
              setQuery(e.target.value);
            }}
            placeholder="Rechercher un nom du carnet"
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span>Présence</span>
          <select className="select" name="presence" defaultValue="unknown">
            <option value="unknown">Inconnue</option>
            <option value="onsite">Présent sur place</option>
            <option value="remote">Présent à distance</option>
            <option value="absent">Absent</option>
          </select>
        </label>
      </div>
      {!chosen && results.length > 0 && query.trim().length >= 2 && (
        <ul className="list" aria-label="Personnes trouvées">
          {results.map((r) => (
            <li key={r.id} className="row">
              <span>{r.title}</span>
              <button type="button" className="btn small" onClick={() => setChosen(r)}>
                Choisir<span className="sr"> {r.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy || !chosen}>
          Ajouter
        </button>
        {chosen && <Tag kind="status">Aucune invitation ne part</Tag>}
      </div>
    </form>
  );
}
