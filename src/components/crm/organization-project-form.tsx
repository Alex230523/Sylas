"use client";

import { ORGANIZATION_PROJECT_RELATIONS, ORGANIZATION_RELATION_LABELS as LABELS } from "@/domains/crm/catalog";
import { submitHandler } from "../forms";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

/** Relier une organisation à un projet existant, après choix explicite (C7) : jamais de projet créé ici. */
export function OrganizationProjectForm({
  organizationId,
  projects,
}: {
  organizationId: string;
  projects: { id: string; label: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  if (!projects.length) return <p className="tiny muted">Aucun projet existant à relier.</p>;
  return (
    <form
      className="stack"
      aria-label="Relier à un projet"
      onSubmit={submitHandler((data) =>
        run(
          () =>
            api(`/api/organizations/${organizationId}/projets`, {
              body: { contextId: data.get("projet"), relation: data.get("relation"), startedOn: data.get("depuis") || null },
            }),
          "Organisation reliée au projet.",
        ),
      )}
    >
      <div className="cluster" style={{ alignItems: "flex-end" }}>
        <label className="field">
          <span>Projet</span>
          <select className="select" name="projet" required>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Relation</span>
          <select className="select" name="relation" defaultValue="partenaire">
            {ORGANIZATION_PROJECT_RELATIONS.map((r) => (
              <option key={r} value={r}>
                {LABELS[r]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Depuis (facultatif)</span>
          <input className="input" type="date" name="depuis" />
        </label>
        <button type="submit" className="btn" disabled={busy}>
          Relier
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
