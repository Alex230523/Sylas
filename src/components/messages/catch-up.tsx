"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Dialog } from "../dialog";
import { formatDateTime, formatDayYear } from "../format";
import { Tag } from "../hud";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./catch-up.module.css";
import media from "./media.module.css";

/**
 * « Rattraper cette conversation » (V7 MSG6, étape 17A) : demandes, changements, décisions et dates d'une période, chacun
 * avec la phrase d'origine et le chemin jusqu'à elle. Le lot reste figé pendant la lecture ; ouvrir cette fenêtre ne
 * marque rien lu.
 */
type Source = { entryId: string; author: string | null; at: string; text: string };
type Report = {
  hidden: boolean;
  from: string | null;
  until: string | null;
  incoming: number;
  mine: number;
  authors: string[];
  voices: number;
  unsureVoices: number;
  spoken: Record<string, { duration: number | null; at: number | null }>;
  files: number;
  partial: boolean;
  unread: string[];
  olderUnread: number;
  points: {
    demands: (Source & { to: "toi" | "groupe"; date: string | null; vague: string | null; state: "attend" | "repondu" | "a-verifier" })[];
    changes: (Source & { summary: string; fromEntryId: string | null })[];
    decisions: Source[];
    dates: (Source & { date: string | null; vague: string | null })[];
  };
};
type Since = "lecture" | "reponse" | "jour" | "semaine" | "mois" | "dates";
const SINCE: Record<Since, string> = {
  lecture: "Depuis ma dernière lecture",
  reponse: "Depuis ma dernière réponse",
  jour: "Aujourd'hui",
  semaine: "Cette semaine",
  mois: "Ce mois",
  dates: "Entre deux dates",
};
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, "0")}`;
const count = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

export function CatchUp({
  threadId,
  title,
  marker,
  latest,
  onReveal,
  onClose,
}: {
  threadId: string;
  title: string;
  /** Où en était la lecture quand la conversation s'est ouverte. */
  marker: string | null;
  /** Le dernier message connu de l'écran : au-delà du lot lu, quelque chose est arrivé depuis. */
  latest: string | null;
  onReveal: (entryId: string) => void;
  onClose: () => void;
}) {
  const [since, setSince] = useState<Since>("lecture");
  const [dates, setDates] = useState({ from: "", to: "" });
  const [report, setReport] = useState<{ data: Report; latest: string | null } | null>(null);
  const [failed, setFailed] = useState("");
  const [round, setRound] = useState(0);
  const { busy, error, notice, run } = useAction();
  const router = useRouter();
  const ready = since !== "dates" || (dates.from !== "" && dates.to !== "" && dates.from <= dates.to);
  const query = new URLSearchParams({ depuis: since });
  if (since === "lecture" && marker) query.set("apres", marker);
  if (since === "dates") {
    query.set("du", dates.from);
    query.set("au", dates.to);
  }
  const path = `/api/messages/fils/${threadId}/rattraper?${query}`;
  useEffect(() => {
    if (!ready) return;
    let live = true;
    api<Report>(path).then(
      (data) => live && (setReport({ data, latest }), setFailed("")),
      (e: Error) => live && setFailed(e.message || "La conversation n'a pas pu être lue."),
    );
    return () => {
      live = false;
    };
    // `latest` ne relance rien : le lot affiché reste figé, un message arrivé depuis se signale.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [path, ready, round]);
  const change = (next: () => void) => {
    setReport(null);
    setFailed("");
    next();
  };
  const data = report?.data;
  const p = data?.points;
  const nothing = p && !p.demands.length && !p.changes.length && !p.decisions.length && !p.dates.length;
  const marked = data ? data.unread.length + data.olderUnread : 0;

  const proof = (s: Source, label = "Voir dans la conversation") => (
    <button type="button" className={media.reveal} onClick={() => onReveal(s.entryId)}>
      {label}
      <span className="sr">
        {" "}
        : message de {s.author ?? title}, {formatDateTime(s.at)}
      </span>
    </button>
  );
  const line = (s: Source) => {
    const voice = data?.spoken[`${s.entryId}/${s.text}`];
    return (
      <p className="tiny soft">
        {s.author ?? title} · {formatDateTime(s.at)}
        {voice &&
          ` · d'après un vocal${voice.duration ? ` de ${clock(voice.duration)}` : ""}${voice.at === null ? "" : `, à ${clock(voice.at)}`}`}
      </p>
    );
  };
  const due = (d: { date: string | null; vague: string | null }) => (d.date ? formatDayYear(d.date) : d.vague ? `« ${d.vague} »` : null);

  return (
    <Dialog open onClose={onClose} title="Rattraper la conversation" subtitle={title}>
      <div className={styles.body}>
        <div className={media.filters} role="search" aria-label="Période à rattraper">
          <label className={`field ${styles.period}`}>
            <span>Période</span>
            <select className="select" value={since} onChange={(e) => change(() => setSince(e.target.value as Since))}>
              {(Object.keys(SINCE) as Since[]).map((s) => (
                <option key={s} value={s}>
                  {SINCE[s]}
                </option>
              ))}
            </select>
          </label>
          {since === "dates" && (
            <>
              <label className="field">
                <span>Du</span>
                <input
                  className="input"
                  type="date"
                  value={dates.from}
                  onChange={(e) => change(() => setDates({ ...dates, from: e.target.value }))}
                />
              </label>
              <label className="field">
                <span>Au</span>
                <input
                  className="input"
                  type="date"
                  value={dates.to}
                  onChange={(e) => change(() => setDates({ ...dates, to: e.target.value }))}
                />
              </label>
            </>
          )}
        </div>
        {!ready ? (
          <p className="muted">Choisis deux dates, la première avant la seconde.</p>
        ) : failed ? (
          <p role="alert">{failed}</p>
        ) : !data || !p ? (
          <p role="status">Lecture…</p>
        ) : data.hidden ? (
          <p className="muted">Mode privé : SYLAS ne tire rien de cette conversation.</p>
        ) : data.incoming + data.mine === 0 ? (
          <p className="muted" role="status">
            Aucun message sur cette période.
          </p>
        ) : (
          <>
            <p className="tiny" role="status">
              {count(data.incoming, "message reçu", "messages reçus")}
              {data.mine > 0 && `, ${count(data.mine, "envoyé")}`}
              {data.from && `, depuis le ${formatDateTime(data.from)}`}.
              {data.partial && " Période très longue : seuls les 2 000 derniers messages ont été lus."}
            </p>
            {latest !== report.latest && (
              <p className="tiny" role="status">
                De nouveaux messages sont arrivés depuis.{" "}
                <button type="button" className="link-button" onClick={() => change(() => setRound((r) => r + 1))}>
                  Actualiser
                </button>
              </p>
            )}
            {nothing && <p>Ni demande, ni changement, ni décision, ni date repérés dans ces messages.</p>}
            {p.demands.length > 0 && (
              <section aria-labelledby="rattraper-demandes">
                <h3 id="rattraper-demandes">Demandes</h3>
                <ul className={media.rows}>
                  {p.demands.map((d) => (
                    <li key={`${d.entryId}/${d.text}`} className={media.item}>
                      <p className={media.excerpt}>{d.text}</p>
                      <p className="cluster">
                        {d.state === "repondu" ? (
                          <Tag kind="status" tone="ok">
                            Répondu ensuite
                          </Tag>
                        ) : d.state === "a-verifier" ? (
                          <Tag kind="status">Tu as écrit ensuite : à vérifier</Tag>
                        ) : (
                          <Tag kind="status" tone="warning">
                            {d.to === "toi" ? "En attente de ta réponse" : "Posée au groupe"}
                          </Tag>
                        )}
                        {due(d) && <span className="tiny">Parle de : {due(d)}</span>}
                      </p>
                      {line(d)}
                      {proof(d)}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {p.changes.length > 0 && (
              <section aria-labelledby="rattraper-changements">
                <h3 id="rattraper-changements">Changements</h3>
                <ul className={media.rows}>
                  {p.changes.map((c) => (
                    <li key={`${c.entryId}/${c.summary}`} className={media.item}>
                      <p className={media.excerpt}>
                        <strong>{c.summary}</strong>
                      </p>
                      <p>« {c.text} »</p>
                      {line(c)}
                      <div className="cluster">
                        {proof(c, "Voir le changement")}
                        {c.fromEntryId && proof({ ...c, entryId: c.fromEntryId }, "Voir ce qui était dit avant")}
                      </div>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {p.decisions.length > 0 && (
              <section aria-labelledby="rattraper-decisions">
                <h3 id="rattraper-decisions">Décisions</h3>
                <ul className={media.rows}>
                  {p.decisions.map((d) => (
                    <li key={d.entryId} className={media.item}>
                      <p className={media.excerpt}>{d.text}</p>
                      {line(d)}
                      {proof(d)}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {p.dates.length > 0 && (
              <section aria-labelledby="rattraper-dates">
                <h3 id="rattraper-dates">Dates citées</h3>
                <ul className={media.rows}>
                  {p.dates.map((d) => (
                    <li key={`${d.entryId}/${d.text}`} className={media.item}>
                      <p className={media.excerpt}>{d.text}</p>
                      <p className="tiny">Parle de : {due(d)}</p>
                      {line(d)}
                      {proof(d)}
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {data.voices + data.unsureVoices + data.files > 0 && (
              <p className="tiny">
                Non lus par SYLAS :{" "}
                {[
                  data.voices > 0 && count(data.voices, "vocal non transcrit", "vocaux non transcrits"),
                  data.unsureVoices > 0 && count(data.unsureVoices, "vocal trop incertain", "vocaux trop incertains"),
                  data.files > 0 && count(data.files, "pièce sans texte", "pièces sans texte"),
                ]
                  .filter(Boolean)
                  .join(", ")}
                .
              </p>
            )}
            {Object.keys(data.spoken).length > 0 && (
              <p className="tiny">La transcription d&apos;un vocal peut se tromper : réécoute-le avant de t&apos;y fier.</p>
            )}
            <p className="tiny soft">Repéré par des règles, sans IA : une phrase peut leur échapper. L&apos;original est à un clic.</p>
            {data.unread.length > 0 && (
              <div className="stack" style={{ gap: 6 }}>
                {data.olderUnread > 0 && (
                  <p className="tiny">
                    {count(
                      data.olderUnread,
                      "message plus ancien, hors de cette période, est aussi non lu",
                      "messages plus anciens, hors de cette période, sont aussi non lus",
                    )}
                    {" : la lecture avance d'un bloc et les marquerait en même temps."}
                  </p>
                )}
                <button
                  type="button"
                  className="btn"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => api("/api/messages/resume/lu", { body: { entryIds: data.unread } }),
                      "Marqués lus, jusqu'au dernier message de ce lot.",
                      { refresh: false },
                    ).then((ok) => {
                      if (!ok) return;
                      setReport({ ...report, data: { ...data, unread: [], olderUnread: 0 } });
                      router.refresh();
                    })
                  }
                >
                  {data.olderUnread > 0
                    ? `Marquer les ${marked} messages comme lus`
                    : `Marquer ${marked > 1 ? `les ${marked} messages` : "ce message"} comme lu${marked > 1 ? "s" : ""}`}
                </button>
              </div>
            )}
          </>
        )}
        <Feedback error={error} notice={notice} />
      </div>
    </Dialog>
  );
}
