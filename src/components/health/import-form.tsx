"use client";

import { useMemo, useState } from "react";
import {
  isLimbKind,
  MEASURES,
  OBSERVATION_KINDS,
  SEGMENT_LABELS,
  SEGMENTS,
  type ObservationKind,
  type Segment,
} from "@/domains/health/catalog";
import {
  DATE_FORMATS,
  describeColumns,
  IGNORED_LABELS,
  MAX_IMPORT_CHARS,
  parseCsv,
  unitsFor,
  type ColumnSummary,
  type DateFormat,
  type IgnoredReason,
} from "@/domains/health/file-import-format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

type Report = {
  applied: boolean;
  rows: number;
  readable: number;
  created: number;
  unchanged: number;
  updated: number;
  refused: number;
  duplicates: number;
  empty: number;
  ignored: Record<IgnoredReason, number>;
};

/** Ce qu'Alex dit d'une colonne : rien, la date, l'heure, un chiffre de tension, ou une mesure du catalogue. */
type Role = "" | "date" | "time" | "systolic" | "diastolic" | ObservationKind;

const SHAPES = { date: "des dates", number: "des nombres", text: "du texte", empty: "vide" } as const;
const SCALAR_KINDS: ObservationKind[] = OBSERVATION_KINDS.filter((k) => k !== "blood_pressure");

/**
 * Importer un fichier de mesures (lot B). Le fichier est lu dans le navigateur
 * pour décrire ses colonnes sans montrer une valeur ; rien n'est écrit avant
 * « Importer », qui n'est proposé qu'après une vérification à blanc.
 */
export function ImportForm() {
  const { busy, error, run } = useAction();
  const [text, setText] = useState<string | null>(null);
  const [columns, setColumns] = useState<ColumnSummary[]>([]);
  const [rows, setRows] = useState(0);
  const [problem, setProblem] = useState<string | null>(null);
  const [roles, setRoles] = useState<Record<number, Role>>({});
  const [units, setUnits] = useState<Record<number, string>>({});
  const [segments, setSegments] = useState<Record<number, Segment>>({});
  const [dateFormat, setDateFormat] = useState<DateFormat>("iso");
  const [defaultTime, setDefaultTime] = useState("");
  const [pressureUnit, setPressureUnit] = useState<"mmHg" | "kPa">("mmHg");
  const [origin, setOrigin] = useState("");
  const [report, setReport] = useState<Report | null>(null);

  const mapping = useMemo(() => {
    const find = (role: Role) => columns.find((c) => roles[c.index] === role)?.index;
    const date = find("date");
    const [systolic, diastolic] = [find("systolic"), find("diastolic")];
    if (date === undefined) return null;
    const measures = columns.flatMap((c) => {
      const role = roles[c.index];
      if (!role || role === "date" || role === "time" || role === "systolic" || role === "diastolic") return [];
      // Un membre ne vaut que pour une mesure qui existe par membre : sinon, le corps entier.
      return [
        {
          index: c.index,
          kind: role,
          unit: units[c.index] ?? unitsFor(role)[0]!,
          segment: isLimbKind(role) ? (segments[c.index] ?? "") : "",
        },
      ];
    });
    if (!measures.length && (systolic === undefined || diastolic === undefined)) return null;
    return {
      dateColumn: date,
      dateFormat,
      timeColumn: find("time") ?? null,
      defaultTime: defaultTime || null,
      columns: measures,
      pressure: systolic !== undefined && diastolic !== undefined ? { systolic, diastolic, unit: pressureUnit } : null,
      origin: origin.trim() || null,
    };
  }, [columns, roles, units, segments, dateFormat, defaultTime, pressureUnit, origin]);

  const load = async (file: File | undefined) => {
    setReport(null);
    setText(null);
    setColumns([]);
    setRoles({});
    setUnits({});
    setSegments({});
    setProblem(null);
    if (!file) return;
    if (file.size > MAX_IMPORT_CHARS) return setProblem("Fichier trop grand : 1 Mo au plus.");
    try {
      const content = await file.text();
      const table = parseCsv(content);
      setText(content);
      setRows(table.rows.length);
      setColumns(describeColumns(table));
    } catch (e) {
      setProblem(e instanceof RangeError ? `Fichier refusé : ${e.message}.` : "Fichier illisible : il faut un CSV (texte).");
    }
  };

  const send = (apply: boolean) =>
    run(async () => {
      setReport(await api<Report>("/api/medical/import", { body: { text, mapping, apply } }));
    });
  // Changer la correspondance après une vérification l'annule : on n'importe que ce qui vient d'être vérifié.
  const touch =
    <T,>(set: (value: T) => void) =>
    (value: T) => {
      setReport(null);
      set(value);
    };

  return (
    <div className="stack">
      <label className="field">
        <span>Fichier CSV (1 Mo au plus)</span>
        <input className="input" type="file" accept=".csv,text/csv,text/plain" onChange={(e) => void load(e.target.files?.[0])} />
      </label>
      {problem && (
        <p role="alert" className="alert" data-tone="danger">
          {problem}
        </p>
      )}

      {columns.length > 0 && (
        <>
          <p className="tiny soft">
            {rows} ligne{rows > 1 ? "s" : ""}, {columns.length} colonne{columns.length > 1 ? "s" : ""}. Dis ce que chaque colonne contient ;
            celles laissées sur « Ne pas importer » sont ignorées. Aucune valeur du fichier n&apos;est affichée ici.
          </p>
          <div className="table-wrap" tabIndex={0} role="region" aria-label="Colonnes du fichier">
            <table className="table">
              <caption className="sr">Colonnes du fichier et ce qu&apos;elles contiennent</caption>
              <thead>
                <tr>
                  <th scope="col">Colonne</th>
                  <th scope="col">Contient</th>
                  <th scope="col">C&apos;est…</th>
                  <th scope="col">Unité</th>
                  <th scope="col">Partie du corps</th>
                </tr>
              </thead>
              <tbody>
                {columns.map((c) => {
                  const role = roles[c.index] ?? "";
                  const kind = SCALAR_KINDS.includes(role as ObservationKind) ? (role as ObservationKind) : null;
                  return (
                    <tr key={c.index}>
                      <th scope="row" style={{ fontWeight: "inherit", textAlign: "left" }}>
                        {c.header || `Colonne ${c.index + 1}`}
                      </th>
                      <td className="tiny">
                        {SHAPES[c.shape]} · {c.filled} remplie{c.filled > 1 ? "s" : ""}
                      </td>
                      <td>
                        <select
                          className="select"
                          aria-label={`Contenu de la colonne ${c.header || c.index + 1}`}
                          value={role}
                          onChange={(e) => touch(setRoles)({ ...roles, [c.index]: e.target.value as Role })}
                        >
                          <option value="">Ne pas importer</option>
                          <option value="date">La date (avec ou sans heure)</option>
                          <option value="time">L&apos;heure, à part</option>
                          <option value="systolic">Tension : systolique</option>
                          <option value="diastolic">Tension : diastolique</option>
                          {SCALAR_KINDS.map((k) => (
                            <option key={k} value={k}>
                              {MEASURES[k].label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td>
                        {kind ? (
                          <select
                            className="select"
                            aria-label={`Unité de la colonne ${c.header || c.index + 1}`}
                            value={units[c.index] ?? unitsFor(kind)[0]}
                            onChange={(e) => touch(setUnits)({ ...units, [c.index]: e.target.value })}
                          >
                            {unitsFor(kind).map((u) => (
                              <option key={u} value={u}>
                                {u === "count" ? "sans unité" : u}
                              </option>
                            ))}
                          </select>
                        ) : role === "systolic" || role === "diastolic" ? (
                          <select
                            className="select"
                            aria-label="Unité de la tension"
                            value={pressureUnit}
                            onChange={(e) => touch(setPressureUnit)(e.target.value as "mmHg" | "kPa")}
                          >
                            <option value="mmHg">mmHg</option>
                            <option value="kPa">kPa</option>
                          </select>
                        ) : (
                          <span className="tiny soft">—</span>
                        )}
                      </td>
                      <td>
                        {kind && isLimbKind(kind) ? (
                          <select
                            className="select"
                            aria-label={`Partie du corps de la colonne ${c.header || c.index + 1}`}
                            value={segments[c.index] ?? ""}
                            onChange={(e) => touch(setSegments)({ ...segments, [c.index]: e.target.value as Segment })}
                          >
                            {SEGMENTS.map((segment) => (
                              <option key={segment} value={segment}>
                                {SEGMENT_LABELS[segment]}
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span className="tiny soft">—</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          <div className="form-grid">
            <label className="field">
              <span>Les dates sont écrites comme</span>
              <select className="select" value={dateFormat} onChange={(e) => touch(setDateFormat)(e.target.value as DateFormat)}>
                <option value="iso">{DATE_FORMATS.iso} (année d&apos;abord)</option>
                <option value="dmy">{DATE_FORMATS.dmy} (jour d&apos;abord)</option>
                <option value="mdy">{DATE_FORMATS.mdy} (mois d&apos;abord)</option>
              </select>
            </label>
            <label className="field">
              <span>Heure pour les lignes qui n&apos;en ont pas</span>
              <input className="input" type="time" value={defaultTime} onChange={(e) => touch(setDefaultTime)(e.target.value)} />
            </label>
            <label className="field">
              <span>Appareil ou application d&apos;où vient le fichier</span>
              <input className="input" maxLength={120} value={origin} onChange={(e) => touch(setOrigin)(e.target.value)} />
            </label>
          </div>
          <p className="tiny soft">
            Sans heure dans le fichier et sans heure choisie ici, une ligne n&apos;est pas importée : SYLAS n&apos;en invente pas. Les
            heures sont lues à l&apos;heure de Bruxelles.
          </p>

          <Feedback error={error} />
          <div className="cluster">
            <button type="button" className="btn small" disabled={busy || !mapping} onClick={() => void send(false)}>
              Vérifier sans rien écrire
            </button>
            {report && !report.applied && report.created + report.updated > 0 && (
              <button type="button" className="btn small" disabled={busy} onClick={() => void send(true)}>
                Importer {report.created + report.updated} observation{report.created + report.updated > 1 ? "s" : ""}
              </button>
            )}
          </div>
          {!mapping && (
            <p className="tiny soft">Il faut au moins la colonne de la date et une mesure (ou les deux chiffres d&apos;une tension).</p>
          )}
        </>
      )}

      {report && (
        <section role="status" aria-label="Résultat" className="stack" style={{ gap: 6 }}>
          <p>
            <strong>{report.applied ? "Import fait." : "Vérification faite, rien n'est écrit."}</strong>
          </p>
          <ul className="list" style={{ gap: 4 }}>
            <li>
              {report.rows} ligne{report.rows > 1 ? "s" : ""} lue{report.rows > 1 ? "s" : ""}, {report.readable} observation
              {report.readable > 1 ? "s" : ""} lisible{report.readable > 1 ? "s" : ""}.
            </li>
            <li>
              {report.applied ? "Ajoutées" : "À ajouter"} : {report.created} · {report.applied ? "corrigées" : "à corriger"} :{" "}
              {report.updated} · déjà importées à l&apos;identique : {report.unchanged}.
            </li>
            <li>
              Non importées : {report.duplicates} déjà reçues d&apos;une autre source à la même minute, {report.refused} que tu avais
              retirées, {report.empty} cellules vides.
            </li>
            {(Object.keys(IGNORED_LABELS) as IgnoredReason[])
              .filter((r) => report.ignored[r] > 0)
              .map((r) => (
                <li key={r}>
                  Écartées : {report.ignored[r]} — {IGNORED_LABELS[r]}.
                </li>
              ))}
          </ul>
        </section>
      )}
    </div>
  );
}
