"use client";

import { useState } from "react";
import type { WritingStyle } from "@/domains/writing/style";
import {
  describeStyle,
  MIN_SAMPLES,
  PHRASE_LABEL,
  RELATION_LABEL,
  STYLE_CHOICES,
  type StyleRelation,
  type StyleTraits,
} from "@/domains/writing/style-traits";
import { Dialog } from "../dialog";
import { submitHandler } from "../forms";
import { Empty, Tag } from "../hud";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { formatDateTime } from "../format";

/**
 * « Mon style personnel » (V7 M10, étape 13A), dans Réglages › Mails : relever un profil par projet et type de relation,
 * le voir, le corriger, le suspendre, le réinitialiser ou l'effacer.
 */
type Style = Omit<WritingStyle, "learnedAt"> & { learnedAt: string };
type Scope = { contextId: string | null; relation: StyleRelation; mails: number };
const KEYS = Object.keys(STYLE_CHOICES) as (keyof typeof STYLE_CHOICES)[];

export function WritingStyles({
  styles,
  scopes,
  projects,
}: {
  styles: Style[];
  scopes: Scope[];
  projects: { id: string; label: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  const [asking, setAsking] = useState<Scope | null>(null);
  const [editing, setEditing] = useState<Style | null>(null);
  const name = (s: { contextId: string | null; relation: StyleRelation }) =>
    `${s.contextId ? (projects.find((p) => p.id === s.contextId)?.label ?? s.contextId) : "Hors projet"}, ${RELATION_LABEL[s.relation].toLowerCase()}`;
  const free = scopes.filter((s) => !styles.some((x) => x.contextId === s.contextId && x.relation === s.relation));
  const mails = (n: number) => `${n} mail${n > 1 ? "s" : ""}`;
  return (
    <div className="stack">
      <p className="tiny muted">
        L&apos;assistant de rédaction peut écrire comme toi. SYLAS relit tes mails envoyés sur place, sans IA, et ne garde que les
        préférences affichées ici : aucune phrase, aucun nom.
      </p>
      {styles.length > 0 && (
        <ul className="list">
          {styles.map((s) => (
            <li key={s.id} className="stack">
              <div>
                <strong>{name(s)}</strong> {s.suspended && <Tag kind="status">Suspendu</Tag>}
                <p>{describeStyle(s.traits)}</p>
                <p className="tiny muted">
                  {s.traits.phrases.length > 0 && `Tournures : ${s.traits.phrases.map((p) => PHRASE_LABEL[p]).join(", ")}. `}
                  Relevé dans {mails(s.samples)}, le {formatDateTime(s.learnedAt)}
                  {s.corrected.length > 0 && ", corrigé par toi"}.
                </p>
              </div>
              <div className="cluster">
                <button type="button" className="btn small" disabled={busy} onClick={() => setEditing(s)}>
                  Corriger…<span className="sr"> : {name(s)}</span>
                </button>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() =>
                    void run(
                      () => api("/api/redaction/style", { body: { id: s.id, suspended: !s.suspended } }),
                      s.suspended ? "Profil repris." : "Profil suspendu.",
                    )
                  }
                >
                  {s.suspended ? "Reprendre" : "Suspendre"}
                  <span className="sr"> : {name(s)}</span>
                </button>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => setAsking({ contextId: s.contextId, relation: s.relation, mails: s.samples })}
                >
                  Réinitialiser…<span className="sr"> : {name(s)}</span>
                </button>
                <button
                  type="button"
                  className="btn small danger"
                  disabled={busy}
                  onClick={() => void run(() => api(`/api/redaction/style/${s.id}/supprimer`, { body: {} }), "Profil effacé.")}
                >
                  Effacer<span className="sr"> : {name(s)}</span>
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {free.length > 0 ? (
        <div className="stack">
          <h3 className="tiny">Profils à créer</h3>
          <div className="cluster">
            {free.map((s) => (
              <button key={`${s.contextId}/${s.relation}`} type="button" className="btn small" disabled={busy} onClick={() => setAsking(s)}>
                {name(s)} ({mails(s.mails)})…
              </button>
            ))}
          </div>
        </div>
      ) : (
        styles.length === 0 && <Empty>Il faut au moins {MIN_SAMPLES} mails envoyés à un même type de contact pour relever un style.</Empty>
      )}
      {!asking && !editing && <Feedback error={error} notice={notice} />}
      {asking && (
        <Dialog open onClose={() => setAsking(null)} title="Relever mon style" subtitle={name(asking)}>
          <div className="stack">
            <p>
              SYLAS va relire tes mails envoyés de ce groupe sur les 12 derniers mois. Tout se passe ici, rien ne part chez une IA. Sont
              écartés : citations, signatures, transferts et passages privés ou de santé.
            </p>
            {styles.some((s) => s.contextId === asking.contextId && s.relation === asking.relation && s.corrected.length > 0) && (
              <p>Tes corrections sur ce profil seront effacées.</p>
            )}
            <Feedback error={error} />
            <div className="cluster">
              <button
                type="button"
                className="btn primary"
                disabled={busy}
                onClick={() =>
                  void run(
                    () =>
                      api("/api/redaction/style/relever", {
                        body: { contextId: asking.contextId, relation: asking.relation, consent: true },
                      }),
                    "Style relevé.",
                  ).then((ok) => ok && setAsking(null))
                }
              >
                Relire mes mails envoyés
              </button>
            </div>
          </div>
        </Dialog>
      )}
      {editing && (
        <Dialog open onClose={() => setEditing(null)} title="Corriger mon style" subtitle={name(editing)}>
          <form
            className="stack"
            onSubmit={submitHandler(async (data) => {
              const traits = Object.fromEntries(KEYS.map((k) => [k, String(data.get(k))])) as Partial<StyleTraits>;
              const phrases = editing.traits.phrases.filter((p) => data.get(`tournure-${p}`) === "on");
              const ok = await run(
                () => api("/api/redaction/style", { body: { id: editing.id, traits: { ...traits, phrases } } }),
                "Style corrigé.",
              );
              if (ok) setEditing(null);
            })}
          >
            {KEYS.map((k) => (
              <label key={k} className="field">
                <span>{STYLE_CHOICES[k].label}</span>
                <select className="select" name={k} defaultValue={editing.traits[k]}>
                  {Object.entries(STYLE_CHOICES[k].options).map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            ))}
            {editing.traits.phrases.length > 0 && (
              <fieldset className="category-section">
                <legend className="tiny">Tournures à garder</legend>
                {editing.traits.phrases.map((p) => (
                  <label key={p} className="category-choice">
                    <input type="checkbox" name={`tournure-${p}`} defaultChecked /> {PHRASE_LABEL[p]}
                  </label>
                ))}
              </fieldset>
            )}
            <Feedback error={error} />
            <div className="cluster">
              <button type="submit" className="btn primary" disabled={busy}>
                Enregistrer
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
