"use client";

import { useRef, useState } from "react";
import type { ImportBatch, ImportPreview, PinPlan } from "@/domains/travel/pin-traveler-import";
import { formatDay } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Import d'un export Pin Traveler (atlas, 24/12/2026) : choisir les fichiers,
 * LIRE l'aperçu, décider, puis seulement confirmer. Rien n'est écrit avant le
 * bouton « Confirmer l'import ». Sur iPhone, le sélecteur ouvre Fichiers ; sur
 * Mac, on peut déposer plusieurs fichiers d'un coup.
 *
 * Les fichiers sont lus dans le navigateur et envoyés à SYLAS seulement
 * (même origine) ; ils ne sont pas gardés après l'import.
 */
type ExportFile = { name: string; text: string };
type Decision = "defer" | "keep" | "merge";
type Options = {
  confirmUndated: boolean;
  exceptions: string[];
  duplicates: Record<string, Decision>;
  excluded: string[];
  mentions: string[];
};
type Filter = "all" | "new" | "known" | "matched" | "waiting" | "to_confirm";

const EMPTY: Options = { confirmUndated: false, exceptions: [], duplicates: {}, excluded: [], mentions: [] };
const KIND_LABELS = { pins: "épingles", places: "lieux enregistrés", trips: "voyages" } as const;
const OUTCOME_LABELS: Record<PinPlan["outcome"], string> = {
  new: "nouveau",
  known: "déjà là",
  matched: "rapproché",
  renamed: "renommé",
  merged: "fusionné",
  deferred: "en attente",
  excluded: "écarté",
  removed: "retiré par toi",
};
const PRESENCE_LABELS: Record<PinPlan["presence"], string> = {
  dated: "visité (daté)",
  confirmed: "visité, sans date",
  to_confirm: "à confirmer",
  wishlist: "souhait",
};
const SEVERITY_LABELS = { error: "rejet", warning: "à vérifier", info: "pour information" } as const;
const SHOWN = 200;

const toggle = (list: string[], value: string, on: boolean) => (on ? [...new Set([...list, value])] : list.filter((v) => v !== value));

/** `depositId` : l'aperçu porte sur un dépôt du dossier surveillé, déjà dans SYLAS ; il n'y a alors pas de fichier à choisir. */
export function PinTravelerImport({ depositId }: { depositId?: string } = {}) {
  const action = useAction();
  const input = useRef<HTMLInputElement>(null);
  const [files, setFiles] = useState<ExportFile[]>([]);
  const [options, setOptions] = useState<Options>(EMPTY);
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [filter, setFilter] = useState<Filter>("all");

  const look = (nextFiles: ExportFile[], nextOptions: Options) =>
    action.run(
      async () => {
        setPreview(
          depositId
            ? await api<ImportPreview>(`/api/voyages/imports/depots/${depositId}/apercu`, { body: { options: nextOptions } })
            : await api<ImportPreview>("/api/voyages/imports/apercu", { body: { files: nextFiles, options: nextOptions } }),
        );
      },
      "",
      { refresh: false },
    );

  const choose = async (list: FileList | null) => {
    if (!list?.length) return;
    const read = await Promise.all([...list].slice(0, 6).map(async (f) => ({ name: f.name, text: await f.text() })));
    setFiles(read);
    setOptions(EMPTY);
    setPreview(null);
    await look(read, EMPTY);
  };

  const decide = (next: Options) => {
    setOptions(next);
    void look(files, next);
  };

  const confirm = async () => {
    let message = "";
    const done = await action.run(async () => {
      message = (
        depositId
          ? await api<{ message: string }>(`/api/voyages/imports/depots/${depositId}`, { body: { options } })
          : await api<{ message: string }>("/api/voyages/imports", { body: { files, options } })
      ).message;
    });
    if (!done) return;
    setFiles([]);
    setPreview(null);
    setOptions(EMPTY);
    if (input.current) input.current.value = "";
    action.setNotice(message);
  };

  const c = preview?.counts;
  const writes = c ? c.created + c.matched + c.updated + c.tripsCreated + c.links : 0;
  const confirmable =
    preview?.pins.filter((p) => p.confirmable && (p.outcome === "new" || p.outcome === "known" || p.outcome === "matched")) ?? [];
  const waiting =
    preview?.pins.filter((p) => p.outcome === "deferred" || p.outcome === "merged" || options.duplicates[p.fingerprint]) ?? [];
  const rows = (preview?.pins ?? []).filter((p) =>
    filter === "all"
      ? true
      : filter === "waiting"
        ? p.outcome === "deferred"
        : filter === "to_confirm"
          ? p.presence === "to_confirm"
          : filter === "matched"
            ? ["matched", "merged", "renamed"].includes(p.outcome)
            : p.outcome === filter,
  );

  return (
    <div className="stack">
      {depositId ? (
        !preview && (
          <div>
            <button type="button" className="btn small" disabled={action.busy} onClick={() => void look([], options)}>
              Voir l&apos;aperçu
            </button>
          </div>
        )
      ) : (
        <>
          <label className="field">
            <span>Fichiers exportés de Pin Traveler (userPins, userPlaces, userTrips)</span>
            <input
              ref={input}
              className="input"
              type="file"
              multiple
              accept=".csv,text/csv,text/plain"
              disabled={action.busy}
              onChange={(event) => void choose(event.currentTarget.files)}
            />
          </label>
          <p className="tiny soft" style={{ margin: 0 }}>
            Choisis les trois fichiers ensemble. Rien n&apos;est écrit avant ta confirmation, rien n&apos;est jamais supprimé par un import.
          </p>
        </>
      )}
      <Feedback error={action.error} notice={action.notice} code={action.errorCode} />
      {action.busy && !preview && (
        <p role="status" className="tiny soft">
          Lecture des fichiers…
        </p>
      )}

      {preview && c && (
        <section className="stack" aria-label="Aperçu avant import">
          <h3 style={{ margin: 0 }}>Aperçu</h3>
          <ul className="list" style={{ gap: 4 }}>
            {preview.files.map((f) => (
              <li key={f.name} className="row" style={{ flexWrap: "wrap" }}>
                <span>
                  {f.name}
                  <span className="tiny soft"> · {f.kind ? KIND_LABELS[f.kind] : "non reconnu"}</span>
                </span>
                <span className="mono tiny">
                  {f.dataRows} ligne{f.dataRows > 1 ? "s" : ""}
                  {f.alreadyImported ? " · déjà importé" : f.sameContent ? " · même contenu, autre ordre" : ""}
                </span>
              </li>
            ))}
          </ul>
          <p role="status" style={{ margin: 0 }}>
            <b>{c.created}</b> lieu{c.created > 1 ? "x" : ""} à créer · <b>{c.matched}</b> rapproché{c.matched > 1 ? "s" : ""} ·{" "}
            <b>{c.updated}</b> mis à jour · <b>{c.known}</b> déjà là · <b>{c.deferred}</b> en attente · <b>{c.rejected}</b> rejeté
            {c.rejected > 1 ? "s" : ""} · <b>{c.tripsCreated}</b> voyage{c.tripsCreated > 1 ? "s" : ""} ({c.stops} étape
            {c.stops > 1 ? "s" : ""}).
            <span className="tiny soft">
              {" "}
              L&apos;export couvre {c.countriesInFiles} pays ; les pays visités se comptent après tes confirmations.
            </span>
          </p>

          {confirmable.length > 0 && (
            <fieldset className="stack" style={{ gap: 6 }}>
              <legend>Lieux sans visite datée ({confirmable.length})</legend>
              <p className="tiny soft" style={{ margin: 0 }}>
                La source ne donne ni date ni visite comptée pour ces épingles : cela ne dit pas que tu n&apos;y es pas allé. Sans choix,
                elles restent visibles sur la carte avec le statut « À confirmer ».
              </p>
              <label className="row" style={{ justifyContent: "flex-start", gap: 8 }}>
                <input
                  type="checkbox"
                  checked={options.confirmUndated}
                  disabled={action.busy}
                  onChange={(event) => decide({ ...options, confirmUndated: event.currentTarget.checked })}
                />
                <span>Confirmer comme visités les lieux hors liste de souhaits sans visite datée</span>
              </label>
              {options.confirmUndated && (
                <details>
                  <summary>Exceptions ({options.exceptions.length}) : coche les lieux à laisser « À confirmer »</summary>
                  <ul className="list" style={{ gap: 2, maxHeight: 320, overflow: "auto" }}>
                    {confirmable.map((p) => (
                      <li key={p.fingerprint}>
                        <label className="row" style={{ justifyContent: "flex-start", gap: 8 }}>
                          <input
                            type="checkbox"
                            checked={options.exceptions.includes(p.fingerprint)}
                            disabled={action.busy}
                            onChange={(event) =>
                              decide({ ...options, exceptions: toggle(options.exceptions, p.fingerprint, event.currentTarget.checked) })
                            }
                          />
                          <span>
                            {p.name}
                            <span className="tiny soft">
                              {" "}
                              · {p.countryCode ?? "sans pays"} · ligne {p.line}
                            </span>
                          </span>
                        </label>
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </fieldset>
          )}

          {waiting.length > 0 && (
            <fieldset className="stack" style={{ gap: 6 }}>
              <legend>Doublons probables ({waiting.length})</legend>
              {waiting.map((p) => (
                <label key={p.fingerprint} className="field">
                  <span>
                    « {p.name} », ligne {p.line} : même nom qu&apos;une autre épingle, à quelques mètres
                  </span>
                  <select
                    className="select"
                    value={options.duplicates[p.fingerprint] ?? "defer"}
                    disabled={action.busy}
                    onChange={(event) =>
                      decide({ ...options, duplicates: { ...options.duplicates, [p.fingerprint]: event.currentTarget.value as Decision } })
                    }
                  >
                    <option value="defer">Décider plus tard (cette ligne attend)</option>
                    <option value="merge">Fusionner : c&apos;est le même lieu</option>
                    <option value="keep">Garder les deux lieux</option>
                  </select>
                </label>
              ))}
            </fieldset>
          )}

          {preview.trips.map((trip) => (
            <div key={trip.fingerprint} className="stack" style={{ gap: 4 }}>
              <p style={{ margin: 0 }}>
                <b>{trip.title}</b> — du {formatDay(trip.startsOn)} au {formatDay(trip.endsOn)}, {trip.nights} nuit
                {trip.nights > 1 ? "s" : ""}
                <span className="tiny soft">
                  {" "}
                  · {trip.outcome === "new" ? "nouveau voyage" : trip.outcome === "known" ? "déjà importé" : "retiré par toi"}
                </span>
              </p>
              <ol className="list" style={{ gap: 2 }}>
                {trip.stops.map((stop) => (
                  <li key={stop.line}>
                    {stop.name}
                    <span className="tiny soft">
                      {" "}
                      · {stop.arriveOn ? formatDay(stop.arriveOn) : "?"} → {stop.leaveOn ? formatDay(stop.leaveOn) : "?"}
                      {stop.nights !== null ? ` · ${stop.nights} nuit${stop.nights > 1 ? "s" : ""}` : ""} ·{" "}
                      {stop.target === "new" ? "lieu à créer" : "relié à son épingle"}
                    </span>
                    {stop.mentions.length > 0 && (
                      <ul className="list" style={{ gap: 2, margin: "2px 0 4px" }} aria-label={`Lieux nommés dans la note de ${stop.name}`}>
                        {stop.mentions.map((m) => (
                          <li key={m.key}>
                            <label className="row" style={{ justifyContent: "flex-start", gap: 8 }}>
                              <input
                                type="checkbox"
                                checked={m.linked || options.mentions.includes(m.key)}
                                disabled={action.busy || m.linked || trip.outcome === "removed"}
                                onChange={(event) =>
                                  decide({ ...options, mentions: toggle(options.mentions, m.key, event.currentTarget.checked) })
                                }
                              />
                              <span>
                                Relier « {m.name} » à ce voyage
                                <span className="tiny soft">
                                  {" "}
                                  · {m.linked ? "déjà relié" : "nommé dans la note ; un lien, pas une étape ni une nuit"}
                                </span>
                              </span>
                            </label>
                          </li>
                        ))}
                      </ul>
                    )}
                  </li>
                ))}
              </ol>
            </div>
          ))}

          {preview.anomalies.length > 0 && (
            <details open={preview.anomalies.some((a) => a.severity !== "info")}>
              <summary>Points signalés ({preview.anomalies.length})</summary>
              <div
                className="table-wrap"
                tabIndex={0}
                role="group"
                aria-label="Tableau : Anomalies de l'export : fichier, ligne, cause et correction possible"
              >
                <table className="table">
                  <caption className="sr">Anomalies de l&apos;export : fichier, ligne, cause et correction possible</caption>
                  <thead>
                    <tr>
                      <th scope="col">Fichier</th>
                      <th scope="col">Ligne</th>
                      <th scope="col">Nature</th>
                      <th scope="col">Cause</th>
                      <th scope="col">Que faire</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.anomalies.slice(0, SHOWN).map((a, i) => (
                      <tr key={`${a.file}-${a.line}-${a.code}-${i}`}>
                        <td>{a.file}</td>
                        <td className="mono tiny">{a.line ?? "—"}</td>
                        <td>{SEVERITY_LABELS[a.severity]}</td>
                        <td>{a.cause}</td>
                        <td>{a.fix}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {preview.anomalies.length > SHOWN && <p className="tiny soft">Les {SHOWN} premiers points sont affichés.</p>}
            </details>
          )}

          {preview.pins.length > 0 && (
            <details>
              <summary>Toutes les lignes ({preview.pins.length})</summary>
              <label className="field">
                <span>Filtrer</span>
                <select className="select" value={filter} onChange={(event) => setFilter(event.currentTarget.value as Filter)}>
                  <option value="all">Toutes</option>
                  <option value="new">Nouvelles</option>
                  <option value="known">Déjà là</option>
                  <option value="matched">Rapprochées, fusionnées, renommées</option>
                  <option value="waiting">En attente de décision</option>
                  <option value="to_confirm">À confirmer</option>
                </select>
              </label>
              <div className="table-wrap">
                <table className="table">
                  <caption className="sr">Lignes de l&apos;export et ce que l&apos;import en ferait</caption>
                  <thead>
                    <tr>
                      <th scope="col">Ligne</th>
                      <th scope="col">Lieu</th>
                      <th scope="col">Pays</th>
                      <th scope="col">Résultat</th>
                      <th scope="col">Statut</th>
                      <th scope="col">Écarter</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.slice(0, SHOWN).map((p) => (
                      <tr key={p.fingerprint}>
                        <td className="mono tiny">{p.line}</td>
                        <td>
                          {p.name}
                          {p.note && <span className="tiny soft"> · {p.note}</span>}
                        </td>
                        <td>{p.countryCode ?? "—"}</td>
                        <td>{OUTCOME_LABELS[p.outcome]}</td>
                        <td>{PRESENCE_LABELS[p.presence]}</td>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Écarter ${p.name} de ce lot`}
                            checked={options.excluded.includes(p.fingerprint)}
                            disabled={action.busy || p.outcome === "known" || p.outcome === "removed"}
                            onChange={(event) =>
                              decide({ ...options, excluded: toggle(options.excluded, p.fingerprint, event.currentTarget.checked) })
                            }
                          />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {rows.length > SHOWN && (
                <p className="tiny soft">
                  {SHOWN} lignes affichées sur {rows.length} : affine avec le filtre.
                </p>
              )}
            </details>
          )}

          <div className="row" style={{ justifyContent: "flex-start", gap: 8, flexWrap: "wrap" }}>
            <button type="button" className="btn primary" disabled={action.busy || writes === 0} onClick={() => void confirm()}>
              Confirmer l&apos;import
            </button>
            {writes === 0 && <span className="tiny soft">Rien de nouveau dans ces fichiers.</span>}
          </div>
        </section>
      )}
    </div>
  );
}

/** Historique des lots : annuler commence toujours par un essai, qui dit ce qui partirait et ce qui serait gardé. */
export function ImportHistory({ batches }: { batches: ImportBatch[] }) {
  const action = useAction();
  const [trial, setTrial] = useState<{ id: string; message: string } | null>(null);

  const tryUndo = (id: string) =>
    action.run(
      async () => {
        setTrial({ id, message: (await api<{ message: string }>(`/api/voyages/imports/${id}`)).message });
      },
      "",
      { refresh: false },
    );
  const undo = async (id: string) => {
    let message = "";
    const done = await action.run(async () => {
      message = (await api<{ message: string }>(`/api/voyages/imports/${id}`, { method: "DELETE" })).message;
    });
    if (done) {
      setTrial(null);
      action.setNotice(`Lot annulé : ${message}`);
    }
  };

  return (
    <div className="stack">
      <Feedback error={action.error} notice={action.notice} code={action.errorCode} />
      <ul className="list" style={{ gap: 10 }}>
        {batches.map((b) => (
          <li key={b.id} className="stack" style={{ gap: 4 }}>
            <div className="row" style={{ flexWrap: "wrap" }}>
              <span>
                Pin Traveler · {b.mode === "manual" ? "import manuel" : "dossier surveillé"}
                <span className="tiny soft"> · {b.files.map((f) => `${f.name} (${f.dataRows})`).join(", ")}</span>
              </span>
              <span className="mono tiny">{formatDay(b.createdAt.slice(0, 10))}</span>
            </div>
            <p className="tiny soft" style={{ margin: 0 }}>
              {b.counts.created ?? 0} créés · {b.counts.matched ?? 0} rapprochés · {b.counts.updated ?? 0} mis à jour ·{" "}
              {b.counts.tripsCreated ?? 0} voyage(s){b.undoneAt ? ` · annulé le ${formatDay(b.undoneAt.slice(0, 10))}` : ""}
            </p>
            {!b.undoneAt && trial?.id !== b.id && (
              <div>
                <button type="button" className="btn small" disabled={action.busy} onClick={() => void tryUndo(b.id)}>
                  Annuler ce lot…
                </button>
              </div>
            )}
            {trial?.id === b.id && (
              <div className="alert" data-tone="warning" role="group" aria-label="Annulation du lot">
                <p style={{ margin: "0 0 8px" }}>Si tu annules ce lot : {trial.message} Ce que tu as modifié ou relié depuis est gardé.</p>
                <div className="row" style={{ justifyContent: "flex-start", gap: 8 }}>
                  <button type="button" className="btn danger small" disabled={action.busy} onClick={() => void undo(b.id)}>
                    Confirmer l&apos;annulation
                  </button>
                  <button type="button" className="btn small" disabled={action.busy} onClick={() => setTrial(null)}>
                    Garder le lot
                  </button>
                </div>
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
