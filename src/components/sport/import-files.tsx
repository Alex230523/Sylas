"use client";

import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { ApiError, upload } from "../use-api";

/**
 * Importer des courses (29/12/2026) : un ou plusieurs fichiers d'activité, envoyés un par un pour que chacun
 * ait sa réponse (créée, rapprochée, déjà là, ou la raison du refus).
 */
type Option = { id: string; label: string };
type Line = { name: string; state: "waiting" | "sending" | "done" | "failed"; text: string; href?: string };
type Result = { outcome: "created" | "merged" | "updated"; workoutId: string; distanceM: number; track: boolean };

const km = (m: number) => `${(m / 1000).toFixed(1).replace(".", ",")} km`;

function describe(r: Result): string {
  const what =
    r.outcome === "created" ? "sortie créée" : r.outcome === "merged" ? "rapprochée d'une séance déjà là" : "déjà importée, rien de doublé";
  return `${what} · ${km(r.distanceM)}${r.track ? " · trace gardée" : ""}`;
}

export function ActivityFilesImport({ sports, maxMb }: { sports: Option[]; maxMb: number }) {
  const router = useRouter();
  const input = useRef<HTMLInputElement>(null);
  const [sport, setSport] = useState("running");
  const [lines, setLines] = useState<Line[]>([]);
  const [busy, setBusy] = useState(false);

  const send = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    const next: Line[] = files.map((f) => ({ name: f.name, state: "waiting", text: "en attente" }));
    setLines(next);
    for (const [i, file] of files.entries()) {
      const set = (patch: Partial<Line>) => {
        next[i] = { ...next[i]!, ...patch };
        setLines([...next]);
      };
      if (file.size > maxMb * 1024 * 1024) {
        set({ state: "failed", text: `trop lourd (plus de ${maxMb} Mo)` });
        continue;
      }
      set({ state: "sending", text: "envoi…" });
      try {
        const body = new FormData();
        body.set("file", file);
        body.set("sport", sport);
        const result = await upload<Result>("/api/sport/importer", body);
        set({ state: "done", text: describe(result), href: `/sport/seances/${result.workoutId}` });
      } catch (error) {
        set({ state: "failed", text: error instanceof ApiError ? error.message : "L'envoi a échoué." });
      }
    }
    setBusy(false);
    if (input.current) input.current.value = "";
    router.refresh();
  };

  const done = lines.filter((l) => l.state === "done").length;
  const failed = lines.filter((l) => l.state === "failed").length;
  return (
    <div className="stack">
      <div className="cluster" style={{ alignItems: "flex-end" }}>
        <label className="field">
          <span>Sport de ces fichiers</span>
          <select className="select" value={sport} onChange={(e) => setSport(e.target.value)} disabled={busy}>
            {sports.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Fichiers d&apos;activité (.gpx, .tcx, .fit)</span>
          <input
            ref={input}
            className="input"
            type="file"
            multiple
            accept=".gpx,.tcx,.fit,.gz"
            disabled={busy}
            onChange={(e) => void send([...(e.target.files ?? [])])}
          />
        </label>
      </div>
      {lines.length > 0 && (
        <>
          <p className="tiny soft" role="status">
            {busy
              ? "Import en cours…"
              : `${done} importé${done > 1 ? "s" : ""}${failed ? `, ${failed} refusé${failed > 1 ? "s" : ""}` : ""}.`}
          </p>
          <ul className="list" aria-label="Fichiers envoyés">
            {lines.map((l, i) => (
              <li key={`${l.name}-${i}`}>
                <span className={l.state === "done" ? "acc" : l.state === "failed" ? "warn" : "muted"} aria-hidden="true">
                  {l.state === "done" ? "✓ " : l.state === "failed" ? "! " : "… "}
                </span>
                <b>{l.name}</b>
                <span className="tiny muted"> · {l.text}</span>
                {l.href && (
                  <a href={l.href} className="tiny" style={{ marginLeft: 6 }}>
                    voir la séance
                  </a>
                )}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
