"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { ImportPreview, ImportResult, PastImport, PreviewRow, RowStatus } from "@/domains/crm/import";
import { IMPORT_FIELD_IDS, IMPORT_FIELDS, type ImportField, type Mapping } from "@/domains/crm/import-fields";
import { Feedback, useAction } from "../use-action";
import { api, upload } from "../use-api";
import styles from "./import-contacts.module.css";

/**
 * Importer des contacts : choisir un fichier, vérifier ce que SYLAS a compris, décider ligne par ligne, puis importer.
 * Le fichier reste dans le navigateur entre l'aperçu et l'import ; le serveur ne le garde pas.
 */
type Choice = "c" | "f" | "m" | "s";
type Reading = { sheet?: number; mapping?: Mapping };
const PAGE = 50;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;
const STATUS: Partial<Record<RowStatus, string>> = {
  doublon: "Déjà dans tes contacts",
  verifier: "Peut-être déjà là",
  repete: "Répété dans le fichier",
};

export function ImportContacts() {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState<Reading>({});
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [choices, setChoices] = useState<Choice[]>([]);
  const [tag, setTag] = useState("");
  const [icloud, setICloud] = useState(false);
  const [shown, setShown] = useState(PAGE);
  const [result, setResult] = useState<(ImportResult & { tag: string }) | null>(null);

  const bodyOf = (source: File, how: Reading) => {
    const body = new FormData();
    body.set("file", source);
    if (how.sheet !== undefined) body.set("sheet", String(how.sheet));
    if (how.mapping) body.set("mapping", JSON.stringify(how.mapping));
    return body;
  };
  const look = (source: File, how: Reading) =>
    void run(
      async () => {
        const next = await upload<ImportPreview>("/api/contacts/import/apercu", bodyOf(source, how));
        setFile(source);
        setReading(how);
        setPreview(next);
        setChoices(next.rows.map((r) => (r.status === "nouveau" ? "c" : "s")));
        setShown(PAGE);
        setResult(null);
      },
      "",
      { refresh: false },
    );
  const send = () =>
    void run(async () => {
      const body = bodyOf(file!, reading);
      body.set("digest", preview!.digest);
      body.set("choices", choices.join(""));
      if (tag.trim()) body.set("tag", tag.trim());
      if (icloud) body.set("icloud", "oui");
      const done = await upload<ImportResult>("/api/contacts/import", body);
      setResult({ ...done, tag: tag.trim().toLowerCase() });
      setPreview(null);
      setFile(null);
    });
  const choose = (index: number, choice: Choice) => setChoices((old) => old.map((c, i) => (i === index ? choice : c)));

  const rows = (preview?.rows ?? []).map((row, index) => ({ row, index }));
  const fresh = rows.filter(({ row }) => row.status === "nouveau");
  const doubtful = rows.filter(({ row }) => row.status === "doublon" || row.status === "verifier" || row.status === "repete");
  const blank = rows.filter(({ row }) => row.status === "vide");
  const toCreate = choices.filter((c) => c === "c" || c === "f").length;
  const toComplete = choices.filter((c) => c === "m").length;
  const toICloud = rows.filter(({ row, index }) => choices[index] === "m" && row.match?.icloud).length;
  const completable = doubtful.filter(({ row }) => row.status === "doublon" && canComplete(row));
  const named = preview?.columns.some((c) => c.field && ["fullName", "givenName", "familyName", "organization", "email"].includes(c.field));

  return (
    <div className="stack">
      <section className="panel stack" aria-labelledby="t-fichier">
        <h2 id="t-fichier" className="lbl">
          <span>1. Le fichier</span>
        </h2>
        <label className="field">
          <span>Fichier Excel (.xlsx), CSV ou vCard (.vcf)</span>
          <input
            className="input"
            type="file"
            accept=".xlsx,.csv,.tsv,.txt,.vcf,text/csv,text/vcard"
            disabled={busy}
            onChange={(e) => {
              const chosen = e.target.files?.[0];
              if (chosen) look(chosen, {});
            }}
          />
        </label>
        <p className="tiny muted">
          Rien n&apos;est ajouté avant ta validation, et SYLAS ne garde pas le fichier. 2 000 contacts au plus. Une vCard s&apos;exporte
          depuis Contacts sur Mac : Fichier › Exporter.
        </p>
        {busy && <p role="status">Lecture…</p>}
        <Feedback error={error} notice={notice} />
        {result && (
          <p role="status">
            <strong>
              {plural(result.created, "contact créé", "contacts créés")}, {plural(result.completed, "fiche complétée", "fiches complétées")}
              , {plural(result.skipped, "ligne laissée", "lignes laissées")} de côté.
            </strong>{" "}
            {result.appeared > 0 &&
              `${plural(result.appeared, "contact était arrivé", "contacts étaient arrivés")} entre-temps : pas de doublon créé. `}
            <Link href={result.tag ? `/contacts?etiquette=${encodeURIComponent(result.tag)}` : "/contacts"}>Voir mes contacts</Link>
          </p>
        )}
      </section>

      {preview && (
        <>
          {preview.format !== "vcf" && (
            <section className="panel stack" aria-labelledby="t-colonnes">
              <h2 id="t-colonnes" className="lbl">
                <span>2. Les colonnes</span>
              </h2>
              {!named && (
                <p role="alert">
                  Je n&apos;ai pas reconnu de nom, d&apos;organisation ni d&apos;adresse mail : choisis au moins une de ces colonnes.
                </p>
              )}
              {preview.sheets.length > 1 && (
                <label className="field">
                  <span>Feuille du classeur</span>
                  <select
                    className="select"
                    value={preview.sheet}
                    disabled={busy}
                    onChange={(e) => look(file!, { sheet: Number(e.target.value) })}
                  >
                    {preview.sheets.map((s, i) => (
                      <option key={i} value={i}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <details open={!named || undefined}>
                <summary className={styles.summary}>
                  {preview.columns.filter((c) => c.field).length} colonnes lues sur {preview.columns.length} : vérifier ou corriger
                </summary>
                <ul className={styles.columns}>
                  {preview.columns.map((c, i) => (
                    <li key={i}>
                      <label className="field">
                        <span>{c.title}</span>
                        <select
                          className="select"
                          value={c.field ?? ""}
                          disabled={busy}
                          onChange={(e) =>
                            look(file!, {
                              ...reading,
                              mapping: preview.columns.map((x, k) =>
                                k === i ? ((e.target.value || null) as ImportField | null) : x.field,
                              ),
                            })
                          }
                        >
                          <option value="">Ne pas lire</option>
                          {IMPORT_FIELD_IDS.map((f) => (
                            <option key={f} value={f}>
                              {IMPORT_FIELDS[f]}
                            </option>
                          ))}
                        </select>
                      </label>
                      <span className="tiny muted truncate">{c.sample ? `Exemple : ${c.sample}` : "Colonne vide"}</span>
                    </li>
                  ))}
                </ul>
              </details>
            </section>
          )}

          <section className="panel stack" aria-labelledby="t-contacts">
            <h2 id="t-contacts" className="lbl">
              <span>{preview.format === "vcf" ? "2" : "3"}. Les contacts</span> <b>{preview.rows.length}</b>
            </h2>
            <p>
              {plural(fresh.length, "nouveau", "nouveaux")}, {doubtful.length} à décider, {blank.length} sans nom.
              {preview.groups > 0 && ` ${plural(preview.groups, "groupe ignoré", "groupes ignorés")}.`}
            </p>

            {doubtful.length > 0 && (
              <section className="stack" aria-labelledby="t-decider">
                <div className="cluster">
                  <h3 id="t-decider">À décider</h3>
                  {completable.length > 1 && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => setChoices((old) => old.map((c, i) => (completable.some((x) => x.index === i) ? "m" : c)))}
                    >
                      Compléter les {completable.length} fiches sûres
                    </button>
                  )}
                </div>
                <p className="tiny muted">
                  Laissés de côté tant que tu ne choisis rien. Compléter ajoute ce qui manque, sans rien remplacer.
                </p>
                <ul className={styles.rows}>
                  {doubtful.map(({ row, index }) => (
                    <li key={index}>
                      <RowText row={row} />
                      <label className={`field ${styles.choice}`}>
                        <span className="sr">
                          Que faire de {row.name}, ligne {row.line}
                        </span>
                        <select className="select" value={choices[index]} onChange={(e) => choose(index, e.target.value as Choice)}>
                          <option value="s">Laisser de côté</option>
                          {canComplete(row) && (
                            <option value="m">Compléter la fiche{row.match!.icloud ? " (aussi dans iCloud)" : ""}</option>
                          )}
                          <option value="f">Créer quand même</option>
                        </select>
                      </label>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            {fresh.length > 0 && (
              <section className="stack" aria-labelledby="t-nouveaux">
                <div className="cluster">
                  <h3 id="t-nouveaux">Nouveaux</h3>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => {
                      const all = fresh.every(({ index }) => choices[index] === "c");
                      setChoices((old) => old.map((c, i) => (preview.rows[i]!.status === "nouveau" ? (all ? "s" : "c") : c)));
                    }}
                  >
                    {fresh.every(({ index }) => choices[index] === "c") ? "Tout décocher" : "Tout cocher"}
                  </button>
                </div>
                <ul className={styles.rows}>
                  {fresh.slice(0, shown).map(({ row, index }) => (
                    <li key={index}>
                      <label className={styles.check}>
                        <input
                          type="checkbox"
                          checked={choices[index] === "c"}
                          onChange={(e) => choose(index, e.target.checked ? "c" : "s")}
                        />
                        <RowText row={row} />
                      </label>
                    </li>
                  ))}
                </ul>
                {fresh.length > shown && (
                  <button type="button" className="btn" onClick={() => setShown(shown + 200)}>
                    Montrer plus ({fresh.length - shown} restants)
                  </button>
                )}
              </section>
            )}

            {blank.length > 0 && (
              <details>
                <summary className={styles.summary}>
                  {plural(blank.length, "ligne", "lignes")} sans nom, organisation ni adresse mail : laissées de côté
                </summary>
                <p className="tiny">Lignes {blank.map(({ row }) => row.line).join(", ")}.</p>
              </details>
            )}
          </section>

          <section className="panel stack" aria-labelledby="t-importer">
            <h2 id="t-importer" className="lbl">
              <span>{preview.format === "vcf" ? "3" : "4"}. Importer</span>
            </h2>
            <label className="field">
              <span>Étiquette à poser sur les contacts créés (facultatif)</span>
              <input className="input" maxLength={40} value={tag} onChange={(e) => setTag(e.target.value)} />
            </label>
            {preview.icloud && (
              <label className="toggle">
                <input type="checkbox" checked={icloud} onChange={(e) => setICloud(e.target.checked)} /> Créer aussi ces contacts dans
                iCloud
              </label>
            )}
            <p className="tiny muted">
              {icloud
                ? "Ils arriveront sur ton iPhone et ton Mac. « Annuler l'import » ne pourra pas les en retirer."
                : "Les contacts créés restent dans SYLAS, et l'import peut s'annuler."}
              {toICloud > 0 && ` ${plural(toICloud, "fiche complétée partira", "fiches complétées partiront")} aussi vers iCloud.`}
            </p>
            <div>
              <button type="button" className="btn primary" disabled={busy || toCreate + toComplete === 0} onClick={send}>
                {toCreate + toComplete === 0
                  ? "Aucun contact choisi"
                  : `Importer : ${toCreate} à créer${toComplete ? `, ${toComplete} à compléter` : ""}`}
              </button>
            </div>
          </section>
        </>
      )}
      {/* L'écran garde le fichier choisi : quitter la page l'oublie. */}
      {preview && (
        <div>
          <button
            type="button"
            className="btn"
            onClick={() => {
              setPreview(null);
              setFile(null);
              router.refresh();
            }}
          >
            Abandonner
          </button>
        </div>
      )}
    </div>
  );
}

const canComplete = (row: PreviewRow) => Boolean(row.match?.editable && row.match.added.length);

function RowText({ row }: { row: PreviewRow }) {
  return (
    <span className={styles.text}>
      <strong>{row.name}</strong>
      {row.detail && <span className="tiny soft">{row.detail}</span>}
      {row.status === "repete" && <span className="tiny">Répété dans le fichier : déjà ligne {row.sameAs}.</span>}
      {row.match && row.status !== "repete" && (
        <span className="tiny">
          {STATUS[row.status]} :{" "}
          <Link href={`/contacts/${row.match.id}`} target="_blank">
            {row.match.name}
          </Link>{" "}
          ({row.match.reason}).{" "}
          {!row.match.editable
            ? "Son carnet iCloud est en lecture seule."
            : row.match.added.length
              ? `À ajouter : ${row.match.added.join(", ")}.`
              : "Rien à ajouter."}
          {row.match.kept.length > 0 && ` Différent, laissé tel quel : ${row.match.kept.join(", ")}.`}
        </span>
      )}
      {row.problems.length > 0 && (
        <span className={`tiny ${styles.problem}`}>
          Ligne {row.line}, laissé de côté : {row.problems.join(" ; ")}.
        </span>
      )}
    </span>
  );
}

const FORMAT = { xlsx: "Excel", csv: "CSV", vcf: "vCard" } as const;
const when = new Intl.DateTimeFormat("fr-BE", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/Brussels" });

export function PastImports({ imports }: { imports: PastImport[] }) {
  const { busy, error, notice, run, setNotice } = useAction();
  if (!imports.length) return null;
  return (
    <section className="panel stack" aria-labelledby="t-passes">
      <h2 id="t-passes" className="lbl">
        <span>Derniers imports</span>
      </h2>
      <Feedback error={error} notice={notice} />
      <ul className="list">
        {imports.map((m) => (
          <li key={m.id} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
            <span className="grow">
              {FORMAT[m.format]}, {when.format(new Date(m.at))}
              <span className="tiny soft">
                {" "}
                · {plural(m.created, "créé", "créés")}, {plural(m.completed, "complété", "complétés")}
                {m.icloud ? " · aussi dans iCloud" : ""}
                {m.undone ? " · annulé" : ""}
              </span>
            </span>
            {!m.undone && m.removable > 0 && (
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => {
                  const kept = m.created - m.removable;
                  if (
                    !window.confirm(
                      `Retirer ${plural(m.removable, "contact créé", "contacts créés")} par cet import ?${kept ? ` ${kept} modifiés depuis ou déjà retirés ne bougent pas.` : ""} Les fiches complétées gardent leurs ajouts.`,
                    )
                  )
                    return;
                  let removed = 0;
                  void run(async () => {
                    removed = (await api<{ removed: number }>("/api/contacts/import/annuler", { body: { id: m.id } })).removed;
                  }).then((ok) => ok && setNotice(`${plural(removed, "contact retiré", "contacts retirés")}.`));
                }}
              >
                Annuler l&apos;import<span className="sr"> du {when.format(new Date(m.at))}</span>
              </button>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
