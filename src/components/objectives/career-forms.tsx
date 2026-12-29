"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Formulaires d'Objectifs › Carrière (ADR 0076) : ajouter un objectif dans un
 * cadre, tenir sa mesure, changer son état, le retirer. Chaque écriture passe
 * par une action.
 */
export type Option = { id: string; label: string };

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;
const number = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};

/**
 * Un nouvel objectif. Dans un cadre, le projet est fixé (`projectId`, ou rien
 * pour « Mon emploi ») ; avec `projects`, on choisit le projet : c'est ainsi
 * qu'un nouveau cadre apparaît.
 */
export function CareerAdd({ frame, projectId, projects }: { frame: string; projectId?: string | null; projects?: Option[] }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="form-grid"
      aria-label={projects ? "Nouvel objectif pour un projet" : `Nouvel objectif : ${frame}`}
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(() =>
          api("/api/objectifs/carriere", {
            body: {
              title: text(data.get("title")),
              projectId: projects ? optional(data.get("projectId")) : (projectId ?? null),
              targetOn: optional(data.get("targetOn")),
              target: number(data.get("target")),
              unit: optional(data.get("unit")),
            },
          }),
        );
        if (ok) form.reset();
      })}
    >
      {projects && (
        <label className="field" style={{ gridColumn: "1 / -1" }}>
          <span>Projet</span>
          <select className="select" name="projectId" required defaultValue="">
            <option value="" disabled>
              Choisir un projet
            </option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Objectif</span>
        <input className="input" name="title" required maxLength={200} />
      </label>
      <label className="field">
        <span>Échéance</span>
        <input className="input" type="date" name="targetOn" />
      </label>
      <label className="field">
        <span>Cible chiffrée (facultatif)</span>
        <input className="input" name="target" inputMode="decimal" placeholder="10" />
      </label>
      <label className="field">
        <span>Unité</span>
        <input className="input" name="unit" maxLength={40} placeholder="clients, €, clubs…" />
      </label>
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} />
        <button type="submit" className="btn small" disabled={busy}>
          Ajouter l&apos;objectif
        </button>
      </div>
    </form>
  );
}

/** Où j'en suis : la valeur de la mesure, tenue à la main. */
export function CareerValue({ id, value, title, unit }: { id: string; value: number; title: string; unit: string | null }) {
  const { busy, error, run } = useAction();
  return (
    <form
      className="cluster"
      aria-label={`Avancement : ${title}`}
      onSubmit={submitHandler(async (data) => {
        await run(() => api(`/api/objectifs/carriere/${id}`, { method: "PATCH", body: { value: number(data.get("value")) ?? 0 } }));
      })}
    >
      <label className="field">
        <span>Où j&apos;en suis{unit ? ` (${unit})` : ""}</span>
        <input className="input" name="value" inputMode="decimal" defaultValue={String(value)} style={{ width: "8rem" }} />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Mettre à jour<span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} />
    </form>
  );
}

export function CareerStatusButton({ id, status, label, title }: { id: string; status: string; label: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/objectifs/carriere/${id}`, { method: "PATCH", body: { status } }))}
      >
        {label}
        <span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

export function CareerRemove({ id, title }: { id: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => {
          if (!window.confirm(`Retirer l'objectif « ${title} » ?`)) return;
          void run(() => api(`/api/objectifs/carriere/${id}`, { method: "DELETE" }));
        }}
      >
        Retirer<span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}
