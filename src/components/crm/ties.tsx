"use client";

import { useState } from "react";
import { GENERIC_ROLE_TYPE, PERSONAL_TIES } from "@/domains/crm/catalog";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

type Option = { id: string; label: string };
export type TieRole = { id: string; typeId: string; label: string; contextId: string | null };

const CIRCLES = [
  { tag: "famille", label: "Famille" },
  { tag: "ami", label: "Amis" },
] as const;

/**
 * Liens et groupes d'une personne (2 janvier 2027) : ce qu'elle est pour Alex (famille, amis, connaissances,
 * collègues), ses groupes libres (« Potes de l'unif ») et ses projets, sans précision obligatoire. Plusieurs liens à la
 * fois ; chaque appui s'enregistre tout de suite.
 */
export function TiesEditor({
  personId,
  tags,
  roles,
  groups,
  memberOf,
  projects,
  roleTypes,
}: {
  personId: string;
  tags: string[];
  /** Rôles validés et en cours. */
  roles: TieRole[];
  /** Tous les groupes (listes manuelles de l'annuaire). */
  groups: Option[];
  memberOf: string[];
  projects: Option[];
  roleTypes: Option[];
}) {
  const { busy, error, notice, run } = useAction();
  const [naming, setNaming] = useState(false);
  const personal = (typeId: string) => roles.find((r) => r.typeId === typeId && r.contextId === null);
  const projectRoles = roles.filter((r) => r.contextId !== null);
  const projectLabel = (id: string | null) => projects.find((p) => p.id === id)?.label ?? id ?? "";

  const circle = (tag: string) => {
    const next = tags.includes(tag) ? tags.filter((t) => t !== tag) : [...tags, tag];
    return run(() => api(`/api/people/${personId}`, { method: "PATCH", body: { tags: next } }), "Enregistré.");
  };
  const tie = (typeId: string) => {
    const current = personal(typeId);
    return run(
      () =>
        current
          ? api(`/api/contacts/roles/${current.id}`, { method: "DELETE" })
          : api("/api/contacts/roles", { body: { personId, typeId } }),
      "Enregistré.",
    );
  };
  const group = (id: string) =>
    run(
      () =>
        api("/api/contacts/listes/membres", {
          body: { listId: id, personIds: [personId], ...(memberOf.includes(id) ? { remove: true } : {}) },
        }),
      "Enregistré.",
    );

  return (
    <div className="stack">
      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="lbl">Quel lien avec toi ?</legend>
        <div className="cluster">
          {CIRCLES.map((c) => (
            <button
              key={c.tag}
              type="button"
              className="btn small tie"
              aria-pressed={tags.includes(c.tag)}
              disabled={busy}
              onClick={() => void circle(c.tag)}
            >
              {tags.includes(c.tag) ? "✓ " : ""}
              {c.label}
            </button>
          ))}
          {PERSONAL_TIES.map((t) => (
            <button
              key={t.typeId}
              type="button"
              className="btn small tie"
              aria-pressed={Boolean(personal(t.typeId))}
              disabled={busy}
              onClick={() => void tie(t.typeId)}
            >
              {personal(t.typeId) ? "✓ " : ""}
              {t.label}
            </button>
          ))}
        </div>
      </fieldset>

      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="lbl">Groupes</legend>
        <div className="cluster">
          {groups.map((g) => (
            <button
              key={g.id}
              type="button"
              className="btn small tie"
              aria-pressed={memberOf.includes(g.id)}
              disabled={busy}
              onClick={() => void group(g.id)}
            >
              {memberOf.includes(g.id) ? "✓ " : ""}
              {g.label}
            </button>
          ))}
          {!naming && (
            <button type="button" className="btn small" onClick={() => setNaming(true)}>
              + Nouveau groupe
            </button>
          )}
        </div>
        {groups.length === 0 && !naming && (
          <p className="tiny muted">Aucun groupe pour l&apos;instant. Exemple : « Potes de l&apos;unif ».</p>
        )}
        {naming && (
          <form
            className="cluster"
            aria-label="Nouveau groupe"
            onSubmit={submitHandler(async (data) => {
              const name = String(data.get("name") ?? "").trim();
              if (!name) return;
              if (await run(() => api("/api/contacts/listes", { body: { name, kind: "manual", personIds: [personId] } }), "Groupe créé."))
                setNaming(false);
            })}
          >
            <label className="field" style={{ flex: "1 1 200px" }}>
              <span>Nom du groupe</span>
              <input className="input" name="name" required maxLength={80} autoComplete="off" autoFocus />
            </label>
            <button type="submit" className="btn small" disabled={busy}>
              Créer et y ranger
            </button>
            <button type="button" className="btn small" onClick={() => setNaming(false)}>
              Annuler
            </button>
          </form>
        )}
      </fieldset>

      <fieldset className="stack" style={{ gap: 8 }}>
        <legend className="lbl">Projets</legend>
        {projectRoles.length > 0 && (
          <ul className="list" style={{ gap: 6 }} aria-label="Projets de la personne">
            {projectRoles.map((r) => (
              <li key={r.id} className="row">
                <span>
                  {projectLabel(r.contextId)}
                  {r.typeId !== GENERIC_ROLE_TYPE && <span className="soft"> · {r.label}</span>}
                </span>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => void run(() => api(`/api/contacts/roles/${r.id}`, { method: "DELETE" }), "Retiré.")}
                >
                  Retirer<span className="sr"> {projectLabel(r.contextId)}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        {projects.length === 0 ? (
          <p className="tiny muted">Aucun projet pour l&apos;instant.</p>
        ) : (
          <form
            className="form-grid"
            aria-label="Relier à un projet"
            onSubmit={submitHandler(async (data, form) => {
              const contextId = String(data.get("contextId") ?? "");
              if (!contextId) return;
              const typeId = String(data.get("typeId") || GENERIC_ROLE_TYPE);
              if (await run(() => api("/api/contacts/roles", { body: { personId, contextId, typeId } }), "Relié au projet.")) form.reset();
            })}
          >
            <label className="field">
              <span>Projet</span>
              <select className="select" name="contextId" required defaultValue="">
                <option value="" disabled>
                  Choisir
                </option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <label className="field">
              <span>Précision (facultatif)</span>
              <select className="select" name="typeId" defaultValue="">
                <option value="">Aucune</option>
                {roleTypes
                  .filter((t) => t.id !== GENERIC_ROLE_TYPE)
                  .map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.label}
                    </option>
                  ))}
              </select>
            </label>
            <div>
              <button type="submit" className="btn small" disabled={busy}>
                Relier
              </button>
            </div>
          </form>
        )}
      </fieldset>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
