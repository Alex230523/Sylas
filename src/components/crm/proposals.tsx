"use client";

import { useState } from "react";
import Link from "../link";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { exchangeSummary, type ProposalKind } from "@/domains/crm/proposals-format";

/**
 * Fiches proposées (29/12/2026) : cocher, corriger un nom, créer en une fois ; relier à une fiche qui existe ;
 * écarter. Une ligne sans nom ne se coche pas : SYLAS n'invente pas un nom à partir d'une adresse.
 */

export type ProposalRow = {
  key: string;
  kind: ProposalKind;
  source: string;
  givenName: string;
  familyName: string;
  phone: string | null;
  received: number;
  sent: number;
  ago: string;
  match: { id: string; name: string } | null;
};

type Names = Record<string, { givenName: string; familyName: string }>;

export function ContactProposals({ proposals, icloud }: { proposals: ProposalRow[]; icloud: boolean }) {
  const { busy, error, notice, run } = useAction();
  const [names, setNames] = useState<Names>(() =>
    Object.fromEntries(proposals.map((p) => [p.key, { givenName: p.givenName, familyName: p.familyName }])),
  );
  // Rien n'est coché d'office : c'est Alex qui choisit qui entre dans son carnet.
  const [checked, setChecked] = useState<Set<string>>(() => new Set());
  const nameOf = (key: string) => names[key] ?? { givenName: "", familyName: "" };
  const named = (key: string) => {
    const n = nameOf(key);
    return n.givenName.trim() !== "" || n.familyName.trim() !== "";
  };
  const label = (p: ProposalRow) => {
    const n = nameOf(p.key);
    return `${n.givenName} ${n.familyName}`.trim() || p.phone || p.source;
  };
  const chosen = proposals.filter((p) => checked.has(p.key) && named(p.key));
  const toggle = (key: string, on: boolean) =>
    setChecked((current) => {
      const next = new Set(current);
      if (on) next.add(key);
      else next.delete(key);
      return next;
    });
  const rename = (key: string, field: "givenName" | "familyName", value: string) =>
    setNames((current) => ({ ...current, [key]: { ...nameOf(key), ...current[key], [field]: value } }));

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
                entries: chosen.map((p) => ({
                  key: p.key,
                  givenName: nameOf(p.key).givenName.trim(),
                  familyName: nameOf(p.key).familyName.trim(),
                })),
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
          onClick={() => setChecked(new Set(proposals.filter((p) => named(p.key) && !p.match).map((p) => p.key)))}
        >
          Tout cocher
        </button>
        <button type="button" className="btn small" disabled={checked.size === 0} onClick={() => setChecked(new Set())}>
          Tout décocher
        </button>
        <p className="tiny muted">
          {proposals.length > 1 ? `${proposals.length} personnes proposées` : "1 personne proposée"}, des plus fréquentes aux plus rares.
        </p>
      </div>
      <ul className="proposal-list">
        {proposals.map((p) => (
          <li key={p.key} className="proposal-item">
            <label className="toggle proposal-check">
              <input
                type="checkbox"
                checked={checked.has(p.key) && named(p.key)}
                disabled={!named(p.key)}
                onChange={(event) => toggle(p.key, event.target.checked)}
              />
              <span className="sr">Créer la fiche de {label(p)}</span>
            </label>
            <div className="proposal-names">
              <label className="field">
                <span className="lbl">
                  Prénom<span className="sr"> ({p.phone ?? p.source})</span>
                </span>
                <input
                  className="input"
                  value={nameOf(p.key).givenName}
                  maxLength={200}
                  onChange={(event) => rename(p.key, "givenName", event.target.value)}
                />
              </label>
              <label className="field">
                <span className="lbl">
                  Nom<span className="sr"> ({p.phone ?? p.source})</span>
                </span>
                <input
                  className="input"
                  value={nameOf(p.key).familyName}
                  maxLength={200}
                  onChange={(event) => rename(p.key, "familyName", event.target.value)}
                />
              </label>
            </div>
            <div className="proposal-facts">
              <p>
                <span className="chip">{p.kind === "mail" ? "Mail" : p.source}</span>{" "}
                <span className="proposal-source">{p.kind === "mail" ? p.source : (p.phone ?? "Conversation directe")}</span>
              </p>
              <p className="tiny muted">
                {exchangeSummary(p.kind, p.received, p.sent)} · dernier échange {p.ago}
              </p>
              {!named(p.key) && <p className="tiny muted">Donne un nom pour pouvoir créer cette fiche.</p>}
              {p.match && (
                <p className="tiny">
                  Une fiche porte déjà ce nom :{" "}
                  <Link className="lnk" href={`/contacts/${p.match.id}`}>
                    {p.match.name}
                  </Link>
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
                      () => api("/api/contacts/proposes?op=attach", { body: { key: p.key, personId: p.match!.id } }),
                      `Relié à la fiche de ${p.match!.name}.`,
                    )
                  }
                >
                  Relier à cette fiche<span className="sr"> : {label(p)}</span>
                </button>
              )}
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => api("/api/contacts/proposes?op=dismiss", { body: { keys: [p.key] } }),
                    "Écartée : elle ne sera plus proposée.",
                  )
                }
              >
                Écarter<span className="sr"> : {label(p)}</span>
              </button>
            </div>
          </li>
        ))}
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
