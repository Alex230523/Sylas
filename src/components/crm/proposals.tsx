"use client";

import { useState } from "react";
import { LinkButton } from "../hud";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { exchangeSummary, splitDisplayName, type ProposalKind } from "@/domains/crm/proposals-format";
import { GENERIC_ROLE_TYPE } from "@/domains/crm/catalog";

/**
 * Fiches proposées (29/12/2026 ; lecture critique, regroupement, signature, tri et projet le 1er janvier 2027) :
 * cocher, corriger, créer en une fois ; relier à une fiche qui existe ; écarter. Une ligne sans nom ni
 * organisation ne se coche pas : SYLAS n'invente pas un nom à partir d'une adresse.
 */

export type ProposalSourceRow = {
  key: string;
  kind: ProposalKind;
  source: string;
  phone: string | null;
  received: number;
  sent: number;
  ago: string;
};

export type ProposalRow = {
  key: string;
  sources: ProposalSourceRow[];
  nameKind: "person" | "organization";
  givenName: string;
  familyName: string;
  organization: string;
  jobTitle: string;
  organizationFrom: "signature" | "name" | "address" | null;
  jobTitleFrom: "signature" | null;
  written: string | null;
  doubt: string | null;
  received: number;
  sent: number;
  /** L'instant du dernier échange, pour trier ; `ago` est ce qui s'affiche. */
  lastAt: string;
  match: { id: string; name: string } | null;
};

type Option = { id: string; label: string };
type Draft = { givenName: string; familyName: string; organization: string; jobTitle: string; contextId: string; typeId: string };
type Sort = "exchanges" | "recent" | "name";

const ORIGIN = { signature: "lu dans la signature", name: "lu dans le nom", address: "d'après l'adresse" } as const;
const SORTS: { id: Sort; label: string }[] = [
  { id: "exchanges", label: "Plus d'échanges" },
  { id: "recent", label: "Plus récents" },
  { id: "name", label: "Par nom" },
];
const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;

/** Une ligne séparée de son groupe : une seule source, le nom du groupe, rien de deviné en plus. */
const alone = (row: ProposalRow, source: ProposalSourceRow): ProposalRow => ({
  ...row,
  key: source.key,
  sources: [source],
  received: source.received,
  sent: source.sent,
});

export function ContactProposals({
  proposals,
  icloud,
  projects,
  roles,
}: {
  proposals: ProposalRow[];
  icloud: boolean;
  projects: Option[];
  roles: Option[];
}) {
  const { busy, error, notice, run } = useAction();
  // Les groupes qu'Alex a séparés : chacune de leurs sources redevient une ligne.
  const [split, setSplit] = useState<Set<string>>(() => new Set());
  const [sort, setSort] = useState<Sort>("exchanges");
  const [drafts, setDrafts] = useState<Record<string, Partial<Draft>>>({});
  // Une « Entreprise ? » dont Alex a dit « c'est une personne ».
  const [people, setPeople] = useState<Set<string>>(() => new Set());
  // Rien n'est coché d'office : c'est Alex qui choisit qui entre dans son carnet.
  const [checked, setChecked] = useState<Set<string>>(() => new Set());

  const rows = proposals
    .flatMap((p) => (split.has(p.key) ? p.sources.map((source) => alone(p, source)) : [p]))
    .sort((a, b) =>
      sort === "name"
        ? `${a.familyName} ${a.givenName} ${a.organization}`
            .trim()
            .localeCompare(`${b.familyName} ${b.givenName} ${b.organization}`.trim(), "fr")
        : sort === "recent"
          ? b.lastAt.localeCompare(a.lastAt)
          : b.received + b.sent - (a.received + a.sent) || b.lastAt.localeCompare(a.lastAt),
    );
  const draftOf = (p: ProposalRow): Draft => ({
    givenName: p.givenName,
    familyName: p.familyName,
    organization: p.organization,
    jobTitle: p.jobTitle,
    contextId: "",
    typeId: "",
    ...drafts[p.key],
  });
  const edit = (key: string, change: Partial<Draft>) => setDrafts((current) => ({ ...current, [key]: { ...current[key], ...change } }));
  const named = (p: ProposalRow) => {
    const d = draftOf(p);
    return [d.givenName, d.familyName, d.organization].some((value) => value.trim() !== "");
  };
  const label = (p: ProposalRow) => {
    const d = draftOf(p);
    return `${d.givenName} ${d.familyName}`.trim() || d.organization.trim() || p.sources[0]!.phone || p.sources[0]!.source;
  };
  const isOrganization = (p: ProposalRow) => p.nameKind === "organization" && !people.has(p.key);
  const chosen = rows.filter((p) => checked.has(p.key) && named(p));
  const toggle = (key: string, on: boolean) =>
    setChecked((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const keysOf = (p: ProposalRow) => p.sources.map((source) => source.key);
  const sourceCount = rows.reduce((total, p) => total + p.sources.length, 0);

  return (
    <form
      className="panel stack"
      aria-label="Fiches proposées"
      onSubmit={submitHandler(async (data) => {
        if (chosen.length === 0) return;
        const inICloud = icloud && data.get("inICloud") === "on";
        await run(
          () =>
            api("/api/contacts/proposes?op=accept", {
              body: {
                entries: chosen.map((p) => {
                  const d = draftOf(p);
                  return {
                    keys: keysOf(p),
                    givenName: d.givenName.trim(),
                    familyName: d.familyName.trim(),
                    organization: d.organization.trim(),
                    jobTitle: d.jobTitle.trim(),
                    role: d.contextId && d.typeId ? { contextId: d.contextId, typeId: d.typeId } : null,
                  };
                }),
                inICloud,
              },
            }),
          chosen.length > 1 ? `${chosen.length} fiches créées.` : "Fiche créée.",
        );
      })}
    >
      <div className="cluster">
        <button
          type="button"
          className="btn small"
          // Seulement celles qui ont un nom et aucune fiche du même nom : pour celles-ci, le bon geste est de relier.
          onClick={() => setChecked(new Set(rows.filter((p) => named(p) && !p.match).map((p) => p.key)))}
        >
          Tout cocher
        </button>
        <button type="button" className="btn small" disabled={checked.size === 0} onClick={() => setChecked(new Set())}>
          Tout décocher
        </button>
        <p className="tiny muted">
          {plural(rows.length, "personne proposée", "personnes proposées")}
          {sourceCount > rows.length ? ` (${sourceCount} adresses et conversations)` : ""}.
        </p>
        <label className="field proposal-sort">
          <span className="lbl">Trier</span>
          <select className="select" value={sort} onChange={(event) => setSort(event.target.value as Sort)}>
            {SORTS.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <ul className="proposal-list">
        {rows.map((p) => {
          const d = draftOf(p);
          const about = label(p);
          const hint = (text: string) => <span className="tiny muted">{text}</span>;
          return (
            <li key={p.key} className="proposal-item">
              <label className="toggle proposal-check">
                <input
                  type="checkbox"
                  checked={checked.has(p.key) && named(p)}
                  disabled={!named(p)}
                  onChange={(event) => toggle(p.key, event.target.checked)}
                />
                <span className="sr">Créer la fiche de {about}</span>
              </label>
              <div className="proposal-body">
                {isOrganization(p) && (
                  <p>
                    <span className="chip" data-tone="warn">
                      Entreprise ?
                    </span>
                  </p>
                )}
                <div className="proposal-names">
                  <label className="field">
                    <span className="lbl">
                      Prénom<span className="sr"> ({about})</span>
                    </span>
                    <input
                      className="input"
                      value={d.givenName}
                      maxLength={200}
                      onChange={(event) => edit(p.key, { givenName: event.target.value })}
                    />
                    {p.written && !isOrganization(p) && hint(p.doubt ? "à vérifier" : `écrit « ${p.written} »`)}
                  </label>
                  <label className="field">
                    <span className="lbl">
                      Nom<span className="sr"> ({about})</span>
                    </span>
                    <input
                      className="input"
                      value={d.familyName}
                      maxLength={200}
                      onChange={(event) => edit(p.key, { familyName: event.target.value })}
                    />
                    {p.doubt && !isOrganization(p) && hint("à vérifier")}
                  </label>
                  <label className="field">
                    <span className="lbl">
                      Organisation<span className="sr"> ({about})</span>
                    </span>
                    <input
                      className="input"
                      value={d.organization}
                      maxLength={200}
                      onChange={(event) => edit(p.key, { organization: event.target.value })}
                    />
                    {p.organizationFrom && d.organization === p.organization && hint(ORIGIN[p.organizationFrom])}
                  </label>
                  <label className="field">
                    <span className="lbl">
                      Fonction<span className="sr"> ({about})</span>
                    </span>
                    <input
                      className="input"
                      value={d.jobTitle}
                      maxLength={200}
                      onChange={(event) => edit(p.key, { jobTitle: event.target.value })}
                    />
                    {p.jobTitleFrom && d.jobTitle === p.jobTitle && hint(ORIGIN[p.jobTitleFrom])}
                  </label>
                  {projects.length > 0 && (
                    <div className="field proposal-role" role="group" aria-label={`Projet (${about}), précision facultative`}>
                      <span className="lbl">Projet</span>
                      <select
                        className="select"
                        aria-label={`Projet (${about})`}
                        value={d.contextId}
                        onChange={(event) =>
                          edit(p.key, { contextId: event.target.value, typeId: event.target.value ? d.typeId || GENERIC_ROLE_TYPE : "" })
                        }
                      >
                        <option value="">Aucun projet</option>
                        {projects.map((project) => (
                          <option key={project.id} value={project.id}>
                            {project.label}
                          </option>
                        ))}
                      </select>
                      {d.contextId && (
                        <select
                          className="select"
                          aria-label={`Précision, facultative (${about})`}
                          value={d.typeId}
                          onChange={(event) => edit(p.key, { typeId: event.target.value })}
                        >
                          <option value={GENERIC_ROLE_TYPE}>Sans précision</option>
                          {roles
                            .filter((role) => role.id !== GENERIC_ROLE_TYPE)
                            .map((role) => (
                              <option key={role.id} value={role.id}>
                                {role.label}
                              </option>
                            ))}
                        </select>
                      )}
                    </div>
                  )}
                </div>
                <div className="proposal-facts">
                  {p.sources.length > 1 && <p className="tiny proposal-grouped">{p.sources.length} sources réunies en une seule fiche</p>}
                  {p.sources.map((source) => (
                    <p key={source.key}>
                      <span className="chip">{source.kind === "mail" ? "Mail" : source.source}</span>{" "}
                      <span className="proposal-source">
                        {source.kind === "mail" ? source.source : (source.phone ?? "Conversation directe")}
                      </span>{" "}
                      <span className="tiny muted">
                        {exchangeSummary(source.kind, source.received, source.sent)} · dernier échange {source.ago}
                      </span>
                    </p>
                  ))}
                  {!named(p) && <p className="tiny muted">Donne un nom ou une organisation pour pouvoir créer cette fiche.</p>}
                  {p.doubt && !isOrganization(p) && p.nameKind === "person" && (
                    <p className="tiny">
                      Écrit « {p.written} » : l&apos;ordre prénom / nom n&apos;est pas sûr.{" "}
                      <button
                        type="button"
                        className="lnk"
                        onClick={() => edit(p.key, { givenName: d.familyName, familyName: d.givenName })}
                      >
                        Inverser<span className="sr"> le prénom et le nom de {about}</span>
                      </button>
                    </p>
                  )}
                  {p.match && (
                    <p className="tiny">
                      Une fiche porte déjà ce nom : <LinkButton href={`/contacts/${p.match.id}`}>{p.match.name}</LinkButton>
                    </p>
                  )}
                </div>
                <div className="cluster proposal-actions">
                  {p.match && (
                    <button
                      type="button"
                      className="btn small"
                      disabled={busy}
                      onClick={() =>
                        void run(
                          () => api("/api/contacts/proposes?op=attach", { body: { keys: keysOf(p), personId: p.match!.id } }),
                          `Relié à la fiche de ${p.match!.name}.`,
                        )
                      }
                    >
                      {p.sources.length > 1 ? `Relier les ${p.sources.length} à cette fiche` : "Relier à cette fiche"}
                      <span className="sr"> : {about}</span>
                    </button>
                  )}
                  {p.sources.length > 1 && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => {
                        toggle(p.key, false);
                        setSplit((current) => new Set(current).add(p.key));
                      }}
                    >
                      Séparer<span className="sr"> les sources de {about}</span>
                    </button>
                  )}
                  {isOrganization(p) && (
                    <button
                      type="button"
                      className="btn small"
                      onClick={() => {
                        // Le nom écrit redevient un prénom et un nom, comme avant la lecture critique.
                        setPeople((current) => new Set(current).add(p.key));
                        edit(p.key, { ...splitDisplayName(p.written ?? p.organization), organization: "" });
                      }}
                    >
                      C&apos;est une personne<span className="sr"> : {about}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => api("/api/contacts/proposes?op=dismiss", { body: { keys: keysOf(p) } }),
                        "Écartée : elle ne sera plus proposée.",
                      )
                    }
                  >
                    Écarter<span className="sr"> : {about}</span>
                  </button>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="row proposal-footer">
        {icloud ? (
          <label className="toggle">
            <input type="checkbox" name="inICloud" defaultChecked />
            <span>Créer aussi dans mes contacts iCloud (iPhone, Mac)</span>
          </label>
        ) : (
          <p className="tiny muted">Aucun carnet iCloud modifiable : les fiches restent dans SYLAS.</p>
        )}
        <button type="submit" className="btn primary" disabled={busy || chosen.length === 0}>
          {chosen.length > 1
            ? `Créer les ${chosen.length} fiches cochées`
            : chosen.length === 1
              ? "Créer la fiche cochée"
              : "Coche une fiche à créer"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
