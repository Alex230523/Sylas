"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  APPLE_FAMILIES,
  APPLE_FAMILY_LABELS,
  AppleExportReader,
  familyCounts,
  metricBatches,
  parseAppleRoute,
  workoutPayload,
  type AppleExportSummary,
  type AppleFamily,
} from "@/domains/health/apple-export";
import { formatDayYear } from "../format";
import { ApiError, api } from "../use-api";
import { readZipDirectory, readZipEntry, streamZipEntry, type ZipEntry } from "../sport/zip-file";

/**
 * Importer tout l'historique de l'app Santé d'Apple (demande d'Alex du 30/12/2026). L'export (`export.zip`, ou
 * le dossier `apple_health_export` une fois décompressé) n'est pas envoyé : il est ouvert ici, dans le
 * navigateur. Seul ce que SYLAS suit part vers lui, par lots, au format qu'il reçoit déjà chaque jour.
 * « Vérifier » ne garde rien ; « Importer » est rejouable : rien n'est doublé, et une mesure du jour déjà là
 * n'est jamais remplacée.
 */
type Source =
  { kind: "zip"; file: File; xml: ZipEntry; routes: Map<string, ZipEntry> } | { kind: "folder"; xml: File; routes: Map<string, File> };
type Totals = {
  created: number;
  twins: number;
  updated: number;
  metrics: number;
  observations: number;
  alreadyThere: number;
  ignored: number;
  routes: number;
  routesMissing: number;
};
type Receipt = {
  workouts: { created: number; updated: number; merged: number; duplicates: number };
  metrics: number;
  observations: number;
  ignored: number;
  alreadyThere: number;
};

const XML_NAME = /(?:^|\/)(?:export|exportation)\.xml$/i;
const ROUTE_NAME = /(?:^|\/)workout-routes\/([^/]+\.gpx)$/i;
const ROUTE_MAX = 40 * 1024 * 1024;
const BATCH_BYTES = 4 * 1024 * 1024;
const BATCH_COUNT = 15;
const number = new Intl.NumberFormat("fr-BE");
const plural = (n: number, one: string, many = `${one}s`) => `${number.format(n)} ${n > 1 ? many : one}`;
const EMPTY: Totals = {
  created: 0,
  twins: 0,
  updated: 0,
  metrics: 0,
  observations: 0,
  alreadyThere: 0,
  ignored: 0,
  routes: 0,
  routesMissing: 0,
};

async function openSource(files: File[]): Promise<Source> {
  const zip = files.length === 1 && /\.zip$/i.test(files[0]!.name) ? files[0]! : null;
  if (zip) {
    const list = await readZipDirectory(zip);
    const xml = list.find((e) => XML_NAME.test(e.name));
    if (!xml) throw new Error("Cette archive ne contient pas « export.xml » : ce n'est pas l'export de l'app Santé.");
    const routes = new Map<string, ZipEntry>();
    for (const entry of list) {
      const name = ROUTE_NAME.exec(entry.name)?.[1];
      if (name) routes.set(name, entry);
    }
    return { kind: "zip", file: zip, xml, routes };
  }
  const path = (file: File) => file.webkitRelativePath || file.name;
  const xml = files.find((file) => XML_NAME.test(path(file)));
  if (!xml) throw new Error("Ce dossier ne contient pas « export.xml » : choisis le dossier « apple_health_export ».");
  const routes = new Map<string, File>();
  for (const file of files) {
    const name = ROUTE_NAME.exec(path(file))?.[1];
    if (name) routes.set(name, file);
  }
  return { kind: "folder", xml, routes };
}

async function readRoute(source: Source, routePath: string): Promise<string | null> {
  const name = routePath.split("/").pop() ?? "";
  if (source.kind === "zip") {
    const entry = source.routes.get(name);
    return entry ? new TextDecoder().decode(await readZipEntry(source.file, entry, ROUTE_MAX)) : null;
  }
  const file = source.routes.get(name);
  return file && file.size <= ROUTE_MAX ? file.text() : null;
}

export function AppleExportImport() {
  const router = useRouter();
  const [source, setSource] = useState<Source | null>(null);
  const [summary, setSummary] = useState<AppleExportSummary | null>(null);
  const [chosen, setChosen] = useState<AppleFamily[]>([...APPLE_FAMILIES]);
  const [reading, setReading] = useState<number | null>(null);
  const [busy, setBusy] = useState<"check" | "import" | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [result, setResult] = useState<{ applied: boolean; totals: Totals } | null>(null);
  const [error, setError] = useState("");

  const open = async (list: FileList | null) => {
    setSource(null);
    setSummary(null);
    setResult(null);
    setProgress(null);
    setError("");
    const files = [...(list ?? [])];
    if (!files.length) return;
    try {
      const opened = await openSource(files);
      const total = opened.xml.size;
      const stream = opened.kind === "zip" ? await streamZipEntry(opened.file, opened.xml) : opened.xml.stream();
      const reader = new AppleExportReader();
      const text = new TextDecoder();
      const bytes = stream.getReader();
      let read = 0;
      setReading(0);
      for (;;) {
        const { done, value } = await bytes.read();
        if (done) break;
        read += value.byteLength;
        reader.push(text.decode(value, { stream: true }));
        setReading(total ? Math.min(99, Math.round((read / total) * 100)) : 0);
      }
      reader.push(text.decode());
      const found = reader.finish();
      if (!found.records && !found.workouts.length) throw new Error("Ce fichier ne contient aucune mesure de l'app Santé.");
      const counts = familyCounts(found);
      setChosen(APPLE_FAMILIES.filter((family) => counts[family] > 0));
      setSource(opened);
      setSummary(found);
    } catch (e) {
      setError((e as Error).message || "Export illisible.");
    }
    setReading(null);
  };

  const run = async (apply: boolean) => {
    if (!source || !summary) return;
    setBusy(apply ? "import" : "check");
    setError("");
    setResult(null);
    const totals: Totals = { ...EMPTY };
    const add = (receipt: Receipt) => {
      totals.created += receipt.workouts.created + receipt.workouts.merged;
      totals.twins += receipt.workouts.duplicates;
      totals.updated += receipt.workouts.updated;
      totals.metrics += receipt.metrics;
      totals.observations += receipt.observations;
      totals.alreadyThere += receipt.alreadyThere;
      totals.ignored += receipt.ignored;
    };
    const send = async (payload: unknown) => add(await api<Receipt>("/api/medical/import/apple", { body: { apply, payload } }));
    try {
      const batches = metricBatches(summary, chosen);
      // Par heure de début : deux enregistrements de la même sortie (Strava et une autre app) se suivent et sont rapprochés.
      const workouts = chosen.includes("workouts") ? [...summary.workouts].sort((a, b) => a.start.localeCompare(b.start)) : [];
      const total = batches.length + workouts.length;
      let done = 0;
      setProgress({ done, total });
      for (const batch of batches) {
        await send(batch);
        setProgress({ done: ++done, total });
      }
      let pending: unknown[] = [];
      let bytes = 0;
      const flush = async () => {
        if (!pending.length) return;
        await send({ data: { workouts: pending } });
        done += pending.length;
        pending = [];
        bytes = 0;
        setProgress({ done, total });
      };
      for (const workout of workouts) {
        let route = null;
        if (workout.routePath) {
          try {
            const gpx = await readRoute(source, workout.routePath);
            route = gpx ? parseAppleRoute(gpx) : null;
          } catch {
            route = null;
          }
          if (route && route.length >= 2) totals.routes += 1;
          else totals.routesMissing += 1;
        }
        const payload = workoutPayload(workout, route);
        const size = JSON.stringify(payload).length;
        if (bytes + size > BATCH_BYTES) await flush();
        pending.push(payload);
        bytes += size;
        if (pending.length >= BATCH_COUNT) await flush();
      }
      await flush();
      setResult({ applied: apply, totals });
      if (apply) router.refresh();
    } catch (e) {
      setResult({ applied: apply, totals });
      setError(
        `${e instanceof ApiError ? e.message : "L'envoi a été interrompu."}${
          apply ? " Ce qui est passé est gardé : relance l'import, rien ne sera doublé." : ""
        }`,
      );
    }
    setBusy(null);
    setProgress(null);
  };

  const counts = summary ? familyCounts(summary) : null;
  const ignored = summary ? [...summary.ignored].sort((a, b) => b[1] - a[1]) : [];
  const withRoute = summary?.workouts.filter((w) => w.routePath).length ?? 0;
  const unit: Record<AppleFamily, [string, string]> = {
    steps: ["jour", "jours"],
    energy: ["jour", "jours"],
    body: ["mesure", "mesures"],
    heart: ["jour ou mesure", "jours ou mesures"],
    mindful: ["jour", "jours"],
    workouts: ["séance", "séances"],
  };
  const locked = busy !== null || reading !== null;

  return (
    <div className="stack">
      <div className="form-grid">
        <label className="field">
          <span>L&apos;archive « export.zip »</span>
          <input className="input" type="file" accept=".zip" disabled={locked} onChange={(e) => void open(e.target.files)} />
        </label>
        <label className="field">
          <span>Ou le dossier « apple_health_export » décompressé</span>
          <input
            className="input"
            type="file"
            multiple
            disabled={locked}
            onChange={(e) => void open(e.target.files)}
            {...({ webkitdirectory: "" } as object)}
          />
        </label>
      </div>
      {reading !== null && (
        <p className="tiny soft" role="status">
          Lecture de l&apos;export… {reading} %
        </p>
      )}
      {summary && counts && (
        <>
          <p className="tiny" role="status">
            Export lu : {plural(summary.records, "échantillon")}
            {summary.firstDay && summary.lastDay ? `, du ${formatDayYear(summary.firstDay)} au ${formatDayYear(summary.lastDay)}` : ""}.
            Rien n&apos;a encore été envoyé.
          </p>
          <fieldset className="category-section" disabled={locked}>
            <legend className="tiny">Ce qui sera importé</legend>
            <div className="stack" style={{ gap: 4 }}>
              {APPLE_FAMILIES.map((family) => (
                <label key={family} className="category-choice">
                  <input
                    type="checkbox"
                    checked={chosen.includes(family)}
                    disabled={counts[family] === 0}
                    onChange={(e) => setChosen((prev) => (e.target.checked ? [...prev, family] : prev.filter((f) => f !== family)))}
                  />
                  {APPLE_FAMILY_LABELS[family]}
                  <span className="tiny soft">
                    {" "}
                    · {counts[family] === 0 ? "rien dans cet export" : plural(counts[family], ...unit[family])}
                    {family === "workouts" && withRoute > 0 ? `, dont ${number.format(withRoute)} avec un tracé` : ""}
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
          {summary.sleepDays > 0 && (
            <p className="tiny soft">
              Sommeil : {plural(summary.sleepDays, "nuit")} dans l&apos;export, pas encore importé (les phases de plusieurs sources se
              recouvrent). Les nuits continuent d&apos;arriver par l&apos;envoi de chaque jour.
            </p>
          )}
          {ignored.length > 0 && (
            <details>
              <summary className="tiny">
                Non gardé : {plural(ignored.length, "sorte")} de mesures que SYLAS ne suit pas (
                {plural(
                  ignored.reduce((sum, [, n]) => sum + n, 0),
                  "échantillon",
                )}
                )
              </summary>
              <ul className="list tiny soft" style={{ gap: 2, marginTop: 6 }}>
                {ignored.map(([name, n]) => (
                  <li key={name}>
                    {name} · {number.format(n)}
                  </li>
                ))}
              </ul>
            </details>
          )}
          <div className="cluster">
            <button type="button" className="btn" disabled={locked || !chosen.length} onClick={() => void run(false)}>
              {busy === "check" ? "Vérification…" : "Vérifier sans rien importer"}
            </button>
            <button type="button" className="btn primary" disabled={locked || !chosen.length} onClick={() => void run(true)}>
              {busy === "import" ? "Import en cours…" : "Importer"}
            </button>
          </div>
        </>
      )}
      {progress && busy && (
        <p className="tiny soft" role="status">
          {progress.done} sur {progress.total}…
        </p>
      )}
      {result && !busy && (
        <p className="tiny" role="status">
          {result.applied ? (error ? "Import interrompu" : "Import terminé") : "Vérification faite, rien n'a été gardé"} :{" "}
          {plural(result.totals.metrics + result.totals.observations, "mesure nouvelle", "mesures nouvelles")},{" "}
          {plural(result.totals.alreadyThere, "jour déjà rempli laissé tel quel", "jours déjà remplis laissés tels quels")} ·{" "}
          {plural(result.totals.created, "séance nouvelle", "séances nouvelles")},{" "}
          {plural(result.totals.twins, "rapprochée d'une séance déjà là", "rapprochées d'une séance déjà là")},{" "}
          {plural(result.totals.updated, "mise à jour", "mises à jour")} · {plural(result.totals.routes, "tracé lu", "tracés lus")}
          {result.totals.routesMissing
            ? `, ${plural(result.totals.routesMissing, "tracé absent ou illisible", "tracés absents ou illisibles")}`
            : ""}
          {result.totals.ignored
            ? ` · ${plural(result.totals.ignored, "point écarté", "points écartés")} (unité ou valeur hors bornes)`
            : ""}
          .
        </p>
      )}
      {error && (
        <p className="tiny warn" role="alert">
          {error}
        </p>
      )}
    </div>
  );
}
