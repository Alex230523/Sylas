"use client";

import { useCallback, useMemo, useState } from "react";
import { formatDistance, formatDuration, formatInteger } from "@/domains/sport/format";
import { Dialog } from "../dialog";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { TrekMap, type TrekMapLine, type TrekMapNight } from "./trek-map";

/** Un trek tel que la page le passe (dates en texte, traces allégées). */
export type TrekView = {
  id: string;
  multiDay: boolean;
  title: string;
  notes: string | null;
  firstDay: string;
  lastDay: string;
  nights: number;
  distanceM: number;
  elevationGainM: number;
  kcal: number;
  durationSeconds: number;
  companions: { id: string; name: string }[];
  days: {
    workoutId: string;
    name: string;
    date: string;
    durationSeconds: number | null;
    distanceM: number | null;
    elevationGainM: number | null;
    kcal: number | null;
    temperatureC: number | null;
    line: [number, number][];
  }[];
  /** Randonnée suivante si elle commence au plus deux jours après la fin de celle-ci : on peut les relier. */
  next: { id: string; workoutIds: string[]; title: string; date: string } | null;
};
export type PersonChoice = { id: string; name: string };

/** Une couleur par trek sur la carte et dans la liste (huit teintes lisibles sur le fond clair, puis on recommence). */
export const TREK_COLORS = ["#1d4ed8", "#c2410c", "#047857", "#7c3aed", "#be185d", "#0e7490", "#a16207", "#4b5563"] as const;
export const trekColor = (index: number) => TREK_COLORS[index % TREK_COLORS.length]!;

const DATE = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const SHORT = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", timeZone: "UTC" });
const day = (d: string) => DATE.format(new Date(`${d}T12:00:00Z`));
const short = (d: string) => SHORT.format(new Date(`${d}T12:00:00Z`));

function span(t: TrekView): string {
  if (!t.multiDay) return day(t.firstDay);
  const days = `${t.days.length} jours`;
  const nights = t.nights ? ` · ${t.nights} nuit${t.nights > 1 ? "s" : ""}` : "";
  return `${short(t.firstDay)} → ${day(t.lastDay)} · ${days}${nights}`;
}

function temperatures(t: TrekView): string {
  const values = t.days.map((d) => d.temperatureC).filter((v): v is number => v !== null);
  if (!values.length) return "—";
  const min = Math.min(...values);
  const max = Math.max(...values);
  const f = (v: number) => `${String(v).replace(".", ",")} °C`;
  return min === max ? f(min) : `${f(min)} à ${f(max)}`;
}

export function TreksView({ treks, people, mapInstalled }: { treks: TrekView[]; people: PersonChoice[]; mapInstalled: boolean }) {
  const [selected, setSelected] = useState<string | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const onSelect = useCallback((id: string) => setSelected(id), []);
  const { lines, nights } = useMemo(() => {
    const lines: TrekMapLine[] = [];
    const nights: TrekMapNight[] = [];
    for (const [index, t] of treks.entries()) {
      t.days.forEach((d, i) => {
        if (d.line.length < 2) return;
        const part = t.multiDay ? ` · jour ${i + 1}` : "";
        lines.push({
          entryId: t.id,
          label: `${t.title}${part} · ${formatDistance(d.distanceM)} · ${day(d.date)}`,
          coordinates: d.line,
          color: trekColor(index),
        });
        const end = d.line.at(-1)!;
        if (t.multiDay && i < t.days.length - 1)
          nights.push({ entryId: t.id, label: `Nuit · ${t.title} · après le ${day(d.date)}`, coordinates: end });
      });
    }
    return { lines, nights };
  }, [treks]);
  const current = treks.find((t) => t.id === selected) ?? null;

  return (
    <>
      {mapInstalled ? (
        <TrekMap lines={lines} nights={nights} focus={focus} onSelect={onSelect} />
      ) : (
        <p className="alert" data-tone="warning">
          La carte hors ligne n&apos;est pas encore posée sur le NAS : suis le runbook « Carte sur le NAS ». En attendant, voici la liste
          des treks.
        </p>
      )}
      <section className="panel" aria-labelledby="t-treks">
        <h2 id="t-treks" className="lbl">
          <span>Tous les treks</span>
          <span>{treks.length}</span>
        </h2>
        <ol className="trek-list">
          {treks.map((t, index) => (
            <li key={t.id} className="trek-row" data-multi={t.multiDay || undefined}>
              <div className="trek-row-head">
                <div className="stack" style={{ gap: 2 }}>
                  <strong>
                    {mapInstalled && t.days.some((d) => d.line.length > 1) && (
                      <span className="trek-swatch" style={{ background: trekColor(index) }} aria-hidden="true" />
                    )}
                    {t.title}
                  </strong>
                  <span className="tiny soft">{span(t)}</span>
                </div>
                <p className="trek-figures mono tiny">
                  {formatDistance(t.distanceM)}
                  {t.elevationGainM > 0 && <> · D+ {formatInteger(t.elevationGainM)} m</>}
                  {t.companions.length > 0 && <> · avec {t.companions.map((c) => c.name).join(", ")}</>}
                </p>
                <div className="cluster">
                  {mapInstalled && t.days.some((d) => d.line.length > 1) && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => {
                        setFocus(t.id);
                        document.querySelector(".trek-map")?.scrollIntoView({ behavior: "smooth", block: "center" });
                      }}
                    >
                      Voir sur la carte<span className="sr"> : {t.title}</span>
                    </button>
                  )}
                  <button type="button" className="btn small" onClick={() => setSelected(t.id)}>
                    Détails<span className="sr"> : {t.title}</span>
                  </button>
                </div>
              </div>
              {t.multiDay && (
                <ol className="trek-days" aria-label={`Jours de ${t.title}`}>
                  {t.days.map((d, i) => (
                    <li key={d.workoutId}>
                      <span className="trek-day-dot" aria-hidden="true" />
                      <span>
                        Jour {i + 1} · {short(d.date)} · {formatDistance(d.distanceM)}
                        {d.elevationGainM ? ` · D+ ${formatInteger(d.elevationGainM)} m` : ""}
                      </span>
                      {i < t.days.length - 1 && <span className="trek-night">nuit</span>}
                    </li>
                  ))}
                </ol>
              )}
            </li>
          ))}
        </ol>
      </section>
      {current && <TrekDialog trek={current} people={people} onClose={() => setSelected(null)} />}
    </>
  );
}

function TrekDialog({ trek, people, onClose }: { trek: TrekView; people: PersonChoice[]; onClose: () => void }) {
  const { busy, error, notice, run } = useAction();
  const [companions, setCompanions] = useState(trek.companions);
  const [query, setQuery] = useState("");
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const matches = query.trim()
    ? people.filter((p) => !companions.some((c) => c.id === p.id) && fold(p.name).includes(fold(query.trim()))).slice(0, 6)
    : [];
  const saveCompanions = (next: PersonChoice[]) => {
    setCompanions(next);
    void run(
      () => api(`/api/sport/treks/${trek.id}/compagnons`, { method: "PUT", body: { people: next.map((p) => p.id) } }),
      "Compagnons enregistrés.",
    );
  };
  return (
    <Dialog open onClose={onClose} title={trek.title} subtitle={span(trek)}>
      <dl className="kpis">
        <div>
          <dt>Distance</dt>
          <dd>{formatDistance(trek.distanceM)}</dd>
        </div>
        <div>
          <dt>Dénivelé positif</dt>
          <dd>{trek.elevationGainM ? `${formatInteger(trek.elevationGainM)} m` : "—"}</dd>
        </div>
        <div>
          <dt>Temps</dt>
          <dd>{formatDuration(trek.durationSeconds || null)}</dd>
        </div>
        <div>
          <dt>Calories</dt>
          <dd>{trek.kcal ? `${formatInteger(trek.kcal)} kcal` : "—"}</dd>
        </div>
        <div>
          <dt>Température</dt>
          <dd>{temperatures(trek)}</dd>
        </div>
        {trek.multiDay && (
          <div>
            <dt>Nuits</dt>
            <dd>{trek.nights}</dd>
          </div>
        )}
      </dl>
      {trek.multiDay ? (
        <form
          className="stack"
          style={{ gap: 8 }}
          onSubmit={submitHandler((data) =>
            run(
              () =>
                api("/api/sport/treks", {
                  body: {
                    workoutIds: trek.days.map((d) => d.workoutId),
                    title: String(data.get("title") ?? "").trim() || null,
                    notes: String(data.get("notes") ?? "").trim() || null,
                  },
                }),
              "Trek enregistré.",
            ),
          )}
        >
          <label className="field">
            <span>Nom du trek</span>
            <input className="input" name="title" defaultValue={trek.title} maxLength={200} required />
          </label>
          <label className="field">
            <span>Notes</span>
            <textarea className="input textarea" name="notes" defaultValue={trek.notes ?? ""} rows={2} maxLength={4000} />
          </label>
          <div>
            <button type="submit" className="btn small" disabled={busy}>
              Enregistrer
            </button>
          </div>
        </form>
      ) : (
        trek.notes && <p className="soft">{trek.notes}</p>
      )}
      {trek.multiDay && (
        <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Les jours du trek">
          <table className="table">
            <caption className="sr">Les jours du trek</caption>
            <thead>
              <tr>
                <th scope="col">Jour</th>
                <th scope="col" className="num">
                  Distance
                </th>
                <th scope="col" className="num">
                  D+
                </th>
                <th scope="col" className="num">
                  Temps
                </th>
                <th scope="col" className="num">
                  Temp.
                </th>
              </tr>
            </thead>
            <tbody>
              {trek.days.map((d, i) => (
                <tr key={d.workoutId}>
                  <th scope="row">
                    {i + 1} · {short(d.date)}
                  </th>
                  <td className="num">{formatDistance(d.distanceM)}</td>
                  <td className="num">{d.elevationGainM ? `${formatInteger(d.elevationGainM)} m` : "—"}</td>
                  <td className="num">{formatDuration(d.durationSeconds)}</td>
                  <td className="num">{d.temperatureC === null ? "—" : `${String(d.temperatureC).replace(".", ",")} °C`}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <div className="stack" style={{ gap: 8 }}>
        <h3 className="lbl">
          <span>Compagnons</span>
        </h3>
        {companions.length > 0 ? (
          <ul className="trek-companions" aria-label="Compagnons de route">
            {companions.map((c) => (
              <li key={c.id}>
                <button
                  type="button"
                  className="trek-chip"
                  disabled={busy}
                  onClick={() => saveCompanions(companions.filter((x) => x.id !== c.id))}
                >
                  {c.name}
                  <span aria-hidden="true">×</span>
                  <span className="sr">, retirer</span>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="tiny soft">Personne pour l&apos;instant.</p>
        )}
        <label className="field">
          <span>Ajouter quelqu&apos;un de Contacts</span>
          <input
            className="input"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            autoComplete="off"
            disabled={!people.length}
          />
        </label>
        {matches.length > 0 && (
          <ul className="trek-matches" aria-label="Contacts trouvés">
            {matches.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => {
                    setQuery("");
                    saveCompanions([...companions, p]);
                  }}
                >
                  + {p.name}
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="cluster">
        {trek.next && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() =>
              void run(
                () => api("/api/sport/treks", { body: { workoutIds: [...trek.days.map((d) => d.workoutId), ...trek.next!.workoutIds] } }),
                "Jours reliés en un trek.",
              ).then((ok) => ok && onClose())
            }
          >
            Relier à « {trek.next.title} » ({short(trek.next.date)})
          </button>
        )}
        {trek.multiDay && (
          <button
            type="button"
            className="btn danger"
            disabled={busy}
            onClick={() => {
              if (!window.confirm("Séparer ce trek en randonnées d'un jour ? Les séances restent.")) return;
              void run(() => api(`/api/sport/treks/${trek.id}`, { method: "DELETE" }), "Trek séparé.").then((ok) => ok && onClose());
            }}
          >
            Séparer les jours
          </button>
        )}
      </div>
      <Feedback error={error} notice={notice} />
    </Dialog>
  );
}
