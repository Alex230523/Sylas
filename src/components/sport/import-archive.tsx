"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { parseActivitiesCsv, type StravaArchiveActivity } from "@/domains/sport/strava-archive";
import type { Sport } from "@/domains/sport/format";
import { ApiError, api } from "../use-api";
import { readZipDirectory, readZipEntry, type ZipEntry } from "./zip-file";

/**
 * Déposer l'archive Strava complète (31/12/2026). Le `.zip` n'est pas envoyé : il est ouvert ici, dans le
 * navigateur, et seules les activités des sports choisis partent vers SYLAS, par lots, avec leur trace.
 * Rejouable : relancer après une coupure ne double rien.
 */
type Option = { id: string; label: string };
type Totals = { created: number; updated: number; merged: number; tracks: number; unreadable: number };
type Archive = { file: File; entries: Map<string, ZipEntry>; root: string; csv: string };

const CSV_MAX = 64 * 1024 * 1024;
const TRACK_MAX = 12 * 1024 * 1024;
// Un lot : assez petit pour passer partout, assez gros pour ne pas faire mille allers-retours.
const BATCH_COUNT = 20;
const BATCH_BYTES = 6 * 1024 * 1024;
const TRACK_NAME = /\.(?:gpx|tcx|fit)(?:\.gz)?$/i;
const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

function base64(bytes: Uint8Array): string {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function StravaArchiveImport({ sports }: { sports: Option[] }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<string[]>(["running", "hiking"]);
  const [archive, setArchive] = useState<Archive | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [totals, setTotals] = useState<Totals | null>(null);

  const open = async (file: File | undefined) => {
    setArchive(null);
    setTotals(null);
    setProgress(null);
    setError("");
    if (!file) return;
    try {
      const list = await readZipDirectory(file);
      const csv = list.find((e) => e.name === "activities.csv" || e.name.endsWith("/activities.csv"));
      if (!csv) throw new Error("Cette archive ne contient pas « activities.csv » : ce n'est pas l'export de Strava.");
      setArchive({
        file,
        entries: new Map(list.map((e) => [e.name, e])),
        root: csv.name.slice(0, -"activities.csv".length),
        csv: new TextDecoder().decode(await readZipEntry(file, csv, CSV_MAX)),
      });
    } catch (e) {
      setError((e as Error).message || "Archive illisible.");
    }
  };

  let kept: StravaArchiveActivity[] = [];
  let reading = "";
  if (archive) {
    try {
      const parsed = parseActivitiesCsv(archive.csv, { sports: chosen as Sport[] });
      kept = parsed.activities;
      const withTrack = kept.filter((a) => a.filename && archive.entries.has(archive.root + a.filename)).length;
      reading = `${plural(kept.length, "activité")} à importer, dont ${withTrack} avec une trace · ${parsed.skipped} d'un autre sport${parsed.ignored ? ` · ${plural(parsed.ignored, "ligne")} illisible${parsed.ignored > 1 ? "s" : ""}` : ""}.`;
    } catch (e) {
      reading = (e as Error).message;
    }
  }

  const run = async () => {
    if (!archive || !kept.length) return;
    setBusy(true);
    setError("");
    const sum: Totals = { created: 0, updated: 0, merged: 0, tracks: 0, unreadable: 0 };
    setTotals(null);
    setProgress({ done: 0, total: kept.length });
    try {
      let batch: unknown[] = [];
      let bytes = 0;
      let done = 0;
      const flush = async () => {
        if (!batch.length) return;
        const result = await api<Totals>("/api/sport/importer/archive", { body: { entries: batch } });
        for (const key of Object.keys(sum) as (keyof Totals)[]) sum[key] += result[key];
        done += batch.length;
        batch = [];
        bytes = 0;
        setProgress({ done, total: kept.length });
      };
      for (const a of kept) {
        let file: { name: string; data: string } | null = null;
        const entry = a.filename ? archive.entries.get(archive.root + a.filename) : undefined;
        if (entry && TRACK_NAME.test(entry.name)) {
          try {
            const content = await readZipEntry(archive.file, entry, TRACK_MAX);
            if (bytes + content.length > BATCH_BYTES) await flush();
            file = { name: entry.name.split("/").pop()!, data: base64(content) };
            bytes += content.length;
          } catch {
            // Trace trop lourde ou abîmée : l'activité entre sans elle, et elle est comptée.
            sum.unreadable += 1;
          }
        }
        batch.push({
          activity: {
            stravaId: a.stravaId,
            name: a.name,
            type: a.type.slice(0, 60),
            description: a.description,
            startedAt: a.startedAt.toISOString(),
            elapsedSeconds: a.elapsedSeconds,
            movingSeconds: a.movingSeconds,
            distanceM: a.distanceM,
            elevationGainM: a.elevationGainM,
            calories: a.calories,
            temperatureC: a.temperatureC,
          },
          file,
        });
        if (batch.length >= BATCH_COUNT) await flush();
      }
      await flush();
      setTotals(sum);
      router.refresh();
    } catch (e) {
      setTotals(sum);
      setError(
        `${e instanceof ApiError ? e.message : "L'envoi a été interrompu."} Ce qui est passé est gardé : relance l'import, rien ne sera doublé.`,
      );
    }
    setBusy(false);
  };

  return (
    <div className="stack">
      <label className="field">
        <span>Archive Strava (.zip)</span>
        <input ref={input} className="input" type="file" accept=".zip" disabled={busy} onChange={(e) => void open(e.target.files?.[0])} />
      </label>
      <fieldset className="category-section" disabled={busy}>
        <legend className="tiny">Sports à importer</legend>
        <div className="cluster">
          {sports.map((s) => (
            <label key={s.id} className="category-choice">
              <input
                type="checkbox"
                checked={chosen.includes(s.id)}
                onChange={(e) => setChosen((prev) => (e.target.checked ? [...prev, s.id] : prev.filter((id) => id !== s.id)))}
              />
              {s.label}
            </label>
          ))}
        </div>
      </fieldset>
      {archive && (
        <p className="tiny" role="status">
          {reading}
        </p>
      )}
      {archive && (
        <div>
          <button type="button" className="btn primary" disabled={busy || !kept.length} onClick={() => void run()}>
            {busy ? "Import en cours…" : `Importer ${plural(kept.length, "activité")}`}
          </button>
        </div>
      )}
      {progress && busy && (
        <p className="tiny soft" role="status">
          {progress.done} sur {progress.total}…
        </p>
      )}
      {totals && !busy && (
        <p className="tiny" role="status">
          {error ? "Import interrompu" : "Import terminé"} : {plural(totals.created, "créée")}, {plural(totals.merged, "rapprochée")}{" "}
          d&apos;une séance déjà là, {plural(totals.updated, "mise")} à jour · {plural(totals.tracks, "trace")}{" "}
          {totals.tracks > 1 ? "gardées" : "gardée"}
          {totals.unreadable ? ` · ${plural(totals.unreadable, "trace")} illisible${totals.unreadable > 1 ? "s" : ""}` : ""}.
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
