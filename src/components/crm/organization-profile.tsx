"use client";

import { useId, useState } from "react";
import { ORGANIZATION_KINDS, ORGANIZATION_KIND_INFO, type OrganizationKind, type OrganizationProfile } from "@/domains/crm/catalog";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { NodePicker, type PickedNode } from "./node-picker";

/**
 * Profil d'une organisation : le type choisit les champs proposés. Seuls les champs du type affiché sont
 * envoyés, donc ceux d'un autre type restent tels quels : changer de type n'efface rien.
 */
export function OrganizationProfileForm({
  organization,
}: {
  organization: { id: string; kind: OrganizationKind | null; profile: OrganizationProfile };
}) {
  const { busy, error, notice, run } = useAction();
  const [kind, setKind] = useState<OrganizationKind | "">(organization.kind ?? "");
  const fields = kind ? ORGANIZATION_KIND_INFO[kind].fields : [];
  return (
    <form
      className="stack"
      aria-label="Profil de l'organisation"
      onSubmit={submitHandler(async (data) => {
        const profile = Object.fromEntries(fields.map((f) => [f.key, String(data.get(f.key) ?? "").trim() || null]));
        await run(
          () => api(`/api/organizations/${organization.id}`, { method: "PATCH", body: { kind: kind || null, profile } }),
          "Profil enregistré.",
        );
      })}
    >
      <label className="field">
        <span>Type d&apos;organisation</span>
        <select className="select" name="kind" value={kind} onChange={(e) => setKind(e.target.value as OrganizationKind | "")}>
          <option value="">Sans type</option>
          {ORGANIZATION_KINDS.map((k) => (
            <option key={k} value={k}>
              {ORGANIZATION_KIND_INFO[k].label}
            </option>
          ))}
        </select>
      </label>
      {fields.length > 0 && (
        // La clé remonte les champs quand le type change : chaque champ reprend sa propre valeur enregistrée.
        <div className="form-grid" key={kind}>
          {fields.map((f) => (
            <label key={f.key} className="field">
              <span>{f.group ? `${f.group} : ${f.label.toLowerCase()}` : f.label}</span>
              <input
                className="input"
                name={f.key}
                defaultValue={organization.profile[f.key] ?? ""}
                maxLength={300}
                placeholder={f.placeholder}
                autoComplete="off"
              />
            </label>
          ))}
        </div>
      )}
      <p className="tiny muted">Tous les champs sont facultatifs. Changer de type n&apos;efface rien.</p>
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Donner un rôle à une personne dans l'organisation : coach d'un club, personne de contact d'un sponsor. */
export function OrganizationPersonForm({ organizationId, roles }: { organizationId: string; roles: readonly string[] }) {
  const { busy, error, notice, run } = useAction();
  const [person, setPerson] = useState<PickedNode | null>(null);
  const listId = useId();
  return (
    <form
      className="stack"
      aria-label="Ajouter une personne et son rôle"
      onSubmit={submitHandler(async (data, form) => {
        if (!person) return;
        const ok = await run(
          () =>
            api(`/api/organizations/${organizationId}/personnes`, { body: { personId: person.id, role: String(data.get("role") ?? "") } }),
          "Rôle enregistré.",
        );
        if (ok) {
          setPerson(null);
          form.reset();
        }
      })}
    >
      <NodePicker label="Personne" value={person} onChange={setPerson} organizations={false} mentions={false} />
      <label className="field">
        <span>Rôle</span>
        <input className="input" name="role" required maxLength={120} list={listId} autoComplete="off" />
        <datalist id={listId}>
          {roles.map((r) => (
            <option key={r} value={r} />
          ))}
        </datalist>
      </label>
      <div>
        <button type="submit" className="btn" disabled={busy || !person}>
          Ajouter
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function RemoveOrganizationRole({ organizationId, id, name }: { organizationId: string; id: string; name: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => run(() => api(`/api/organizations/${organizationId}/personnes/${id}`, { method: "DELETE" }))}
      >
        Retirer<span className="sr"> le rôle de {name}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}
