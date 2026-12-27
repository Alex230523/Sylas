"use client";

import Link from "@/components/link";
import { useState } from "react";
import {
  BLOCK_KIND_IDS,
  BLOCK_KINDS,
  formatBlocks,
  formatTotals,
  INTENSITIES,
  INTENSITY_IDS,
  RUN_KIND_IDS,
  RUN_KINDS,
  type BlockKind,
  type Intensity,
  type RunBlock,
  type RunKind,
} from "@/domains/sport/running";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Modèles de sortie de course (plan unique 42) : les quatre modèles de
 * départ en un geste, puis chaque modèle ajusté bloc par bloc (durée ou
 * distance, allure, répétitions, récupération).
 */
export type RunTemplateRow = { id: string; kind: RunKind; name: string; blocks: RunBlock[]; notes: string | null };

/** Une durée ou une distance saisie comme on la pense : minutes, secondes, mètres ou kilomètres. */
type Unit = "min" | "s" | "m" | "km";
type Draft = { kind: BlockKind; repeats: string; value: string; unit: Unit; intensity: Intensity; recValue: string; recUnit: Unit };

function toDraft(b: RunBlock): Draft {
  const split = (e: { unit: "seconds" | "meters"; value: number } | null): [string, Unit] =>
    !e
      ? ["", "s"]
      : e.unit === "meters"
        ? e.value >= 1000 && e.value % 100 === 0
          ? [String(e.value / 1000).replace(".", ","), "km"]
          : [String(e.value), "m"]
        : e.value % 60 === 0
          ? [String(e.value / 60), "min"]
          : [String(e.value), "s"];
  const [value, unit] = split(b.effort);
  const [recValue, recUnit] = split(b.recovery);
  return { kind: b.kind, repeats: String(b.repeats), value, unit, intensity: b.intensity, recValue, recUnit };
}

function toEffort(value: string, unit: Unit) {
  const n = Number(value.replace(",", "."));
  if (!value.trim() || !Number.isFinite(n)) return null;
  if (unit === "min") return { unit: "seconds" as const, value: Math.round(n * 60) };
  if (unit === "km") return { unit: "meters" as const, value: Math.round(n * 1000) };
  return { unit: unit === "s" ? ("seconds" as const) : ("meters" as const), value: Math.round(n) };
}

const toBlocks = (drafts: readonly Draft[]) =>
  drafts.map((d) => {
    const repeats = Math.max(1, Math.round(Number(d.repeats) || 1));
    return {
      kind: d.kind,
      repeats,
      effort: toEffort(d.value, d.unit),
      intensity: d.intensity,
      recovery: repeats > 1 ? toEffort(d.recValue, d.recUnit) : null,
    };
  });

const UNITS: Unit[] = ["min", "s", "m", "km"];

function BlocksEditor({ template }: { template: RunTemplateRow }) {
  const { busy, error, notice, run } = useAction();
  const [drafts, setDrafts] = useState(() => template.blocks.map(toDraft));
  const update = (i: number, patch: Partial<Draft>) => setDrafts(drafts.map((d, j) => (j === i ? { ...d, ...patch } : d)));
  return (
    <form
      className="stack"
      style={{ marginTop: 8 }}
      onSubmit={submitHandler(async (data) => {
        if (data.get("intent") === "retirer") {
          if (!window.confirm(`Retirer le modèle « ${template.name} » ?`)) return;
          await run(() => api(`/api/sport/sorties/${template.id}`, { method: "DELETE" }), "Modèle retiré.");
          return;
        }
        await run(
          () =>
            api(`/api/sport/sorties/${template.id}`, {
              method: "PUT",
              body: {
                kind: String(data.get("kind")),
                name: String(data.get("name") ?? ""),
                blocks: toBlocks(drafts),
                notes: template.notes,
              },
            }),
          "Modèle enregistré.",
        );
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Nom</span>
          <input className="input" name="name" required maxLength={80} defaultValue={template.name} />
        </label>
        <label className="field">
          <span>Sorte</span>
          <select className="select" name="kind" defaultValue={template.kind}>
            {RUN_KIND_IDS.map((k) => (
              <option key={k} value={k}>
                {RUN_KINDS[k]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ol className="prescription-list" aria-label={`Blocs de ${template.name}`}>
        {drafts.map((d, i) => (
          <li key={i} className="prescription-item stack">
            <div className="form-grid">
              <label className="field">
                <span>Bloc {i + 1}</span>
                <select className="select" value={d.kind} onChange={(e) => update(i, { kind: e.target.value as BlockKind })}>
                  {BLOCK_KIND_IDS.map((k) => (
                    <option key={k} value={k}>
                      {BLOCK_KINDS[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Répétitions</span>
                <input className="input" inputMode="numeric" value={d.repeats} onChange={(e) => update(i, { repeats: e.target.value })} />
              </label>
              <label className="field">
                <span>Durée ou distance</span>
                <input
                  className="input"
                  inputMode="decimal"
                  required
                  value={d.value}
                  onChange={(e) => update(i, { value: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Unité</span>
                <select className="select" value={d.unit} onChange={(e) => update(i, { unit: e.target.value as Unit })}>
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Allure</span>
                <select className="select" value={d.intensity} onChange={(e) => update(i, { intensity: e.target.value as Intensity })}>
                  {INTENSITY_IDS.map((k) => (
                    <option key={k} value={k}>
                      {INTENSITIES[k]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Récupération</span>
                <input
                  className="input"
                  inputMode="decimal"
                  value={d.recValue}
                  disabled={Number(d.repeats) <= 1}
                  placeholder={Number(d.repeats) <= 1 ? "une seule fois" : "entre deux"}
                  onChange={(e) => update(i, { recValue: e.target.value })}
                />
              </label>
              <label className="field">
                <span>Unité de récupération</span>
                <select
                  className="select"
                  value={d.recUnit}
                  disabled={Number(d.repeats) <= 1}
                  onChange={(e) => update(i, { recUnit: e.target.value as Unit })}
                >
                  {UNITS.map((u) => (
                    <option key={u} value={u}>
                      {u}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <div>
              <button
                type="button"
                className="btn small danger"
                disabled={drafts.length === 1}
                onClick={() => setDrafts(drafts.filter((_, j) => j !== i))}
              >
                Enlever le bloc {i + 1}
              </button>
            </div>
          </li>
        ))}
      </ol>
      <div className="cluster">
        <button
          type="button"
          className="btn small"
          onClick={() =>
            setDrafts([...drafts, { kind: "main", repeats: "1", value: "10", unit: "min", intensity: "easy", recValue: "", recUnit: "s" }])
          }
        >
          Ajouter un bloc
        </button>
        <button type="submit" name="intent" value="enregistrer" className="btn small primary" disabled={busy}>
          Enregistrer
        </button>
        <button type="submit" name="intent" value="retirer" className="btn small danger" disabled={busy}>
          Retirer le modèle
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function RunTemplatesEditor({ templates }: { templates: RunTemplateRow[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      {templates.length === 0 && <p className="tiny soft">Aucun modèle de sortie. Pars d&apos;un modèle de départ, puis ajuste-le.</p>}
      <ul className="list exercise-list">
        {templates.map((t) => (
          <li key={t.id} className="stack" style={{ gap: 4 }}>
            <div className="row routine-head">
              <strong>{t.name}</strong>
              <span className="tiny muted">
                {RUN_KINDS[t.kind]} · {formatTotals(t.blocks)}
              </span>
            </div>
            <p className="tiny soft" style={{ margin: 0 }}>
              {formatBlocks(t.blocks)}
            </p>
            <p className="tiny" style={{ margin: 0 }}>
              <Link href={`/sport/planifier?section=course&modele=${t.id}`}>
                Planifier dans l&apos;agenda<span className="sr"> : {t.name}</span>
              </Link>
            </p>
            <details>
              <summary className="tiny">Modifier {t.name}</summary>
              <BlocksEditor template={t} />
            </details>
          </li>
        ))}
      </ul>
      <div className="cluster" role="group" aria-label="Modèles de départ">
        {RUN_KIND_IDS.map((k) => (
          <button
            key={k}
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              void run(() => api("/api/sport/sorties/depart", { body: { kind: k } }), `Modèle « ${RUN_KINDS[k]} » créé : ajuste-le.`)
            }
          >
            Créer « {RUN_KINDS[k]} »
          </button>
        ))}
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
