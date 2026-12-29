"use client";

import Link from "@/components/link";
import { useEffect, useRef, useState } from "react";
import type { MapAnswer, MapAnswerPerson } from "@/domains/crm/map-question";
import type { NetworkFacets } from "@/domains/crm/network";
import { submitHandler } from "../forms";
import { api } from "../use-api";
import styles from "./map.module.css";

/**
 * « Ma carte », étape 2 : « Demander à la carte ». Un nom ou une question ; la carte allume les personnes qui répondent
 * et estompe les autres. Celles qui répondent sans être dessinées sont nommées dessous. Rien n'est modifié.
 */
type Known = { id: string; onMap: boolean } & Pick<NetworkFacets, "label" | "contactDays">;

const EXAMPLES = ["Sans nouvelles depuis 6 mois", "Qui peut m'aider en comptabilité ?"];
const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Des personnes à allumer dès l'arrivée : celles d'une ville, depuis la vue Lieux (« Voir leurs liens »). */
export type Spotlight = { label: string; note: string; people: MapAnswerPerson[]; back: { href: string; label: string } };

export function MapAsk({
  known,
  onLight,
  spotlight = null,
}: {
  known: Known[];
  onLight: (ids: ReadonlySet<string> | null) => void;
  spotlight?: Spotlight | null;
}) {
  const [question, setQuestion] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<{
    answer: MapAnswer;
    lit: Known[];
    missing: { id: string; label: string }[];
    back?: Spotlight["back"];
  } | null>(() => {
    if (!spotlight) return null;
    const byId = new Map(known.map((k) => [k.id, k]));
    return {
      answer: { understood: spotlight.label, text: "", note: spotlight.note, people: spotlight.people, rule: null, paths: [], choices: [] },
      lit: spotlight.people.flatMap((p) => byId.get(p.id) ?? []),
      missing: spotlight.people.filter((p) => !byId.has(p.id)),
      back: spotlight.back,
    };
  });
  // Les bulles s'allument à l'arrivée ; ensuite, seules les questions changent l'éclairage.
  const lightOnce = useRef(Boolean(spotlight));
  useEffect(() => {
    if (!lightOnce.current || !result) return;
    lightOnce.current = false;
    onLight(new Set(result.lit.map((k) => k.id)));
  }, [result, onLight]);

  const clear = () => {
    setResult(null);
    setError("");
    onLight(null);
  };
  const ask = async (text: string, target?: string) => {
    if (!text.trim()) return clear();
    setBusy(true);
    setError("");
    try {
      const query = new URLSearchParams({ q: text, ...(target ? { cible: target } : {}) });
      const { answer } = await api<{ answer: MapAnswer }>(`/api/contacts/reseau/demande?${query}`);
      const rule = answer.rule;
      const byId = new Map(known.map((k) => [k.id, k]));
      const lit =
        rule?.kind === "silence"
          ? known.filter((k) => k.contactDays !== null && k.contactDays !== undefined && k.contactDays >= rule.days)
          : rule?.kind === "name"
            ? known.filter((k) => fold(k.label).includes(fold(rule.term)))
            : answer.people.flatMap((p) => byId.get(p.id) ?? []);
      setResult({ answer, lit, missing: answer.people.filter((p) => !byId.has(p.id)) });
      onLight(new Set(lit.map((k) => k.id)));
    } catch (e) {
      setError((e as Error).message || "La carte n'a pas pu répondre : réessaie.");
    } finally {
      setBusy(false);
    }
  };

  const answer = result?.answer;
  const onMap = result?.lit.filter((k) => k.onMap) ?? [];
  // Les personnes déjà nommées avec leur raison ne sont pas répétées sous « Hors de la carte » : la raison le dit.
  const reasoned = answer && answer.paths.length === 0 && answer.people.some((p) => p.detail) ? answer.people.slice(0, 8) : [];
  const offMap = new Set([...(result?.lit.filter((k) => !k.onMap) ?? []), ...(result?.missing ?? [])].map((p) => p.id));
  const outside = [...(result?.lit.filter((k) => !k.onMap) ?? []), ...(result?.missing ?? [])].filter(
    (p) => !reasoned.some((r) => r.id === p.id),
  );
  const never = answer?.rule?.kind === "silence" ? known.filter((k) => k.contactDays === null).length : 0;
  return (
    <section className={`panel ${styles.ask}`} aria-labelledby="demander-carte">
      <form className={styles.askForm} role="search" aria-labelledby="demander-carte" onSubmit={submitHandler(() => ask(question))}>
        <label className="field">
          <span id="demander-carte">Demander à la carte</span>
          <input
            className="input"
            value={question}
            onChange={(e) => setQuestion(e.target.value)}
            placeholder="Un nom, « qui peut m'aider en… », « comment joindre… »"
            maxLength={200}
            autoComplete="off"
          />
        </label>
        <button type="submit" className="btn primary" disabled={busy}>
          Demander
        </button>
        {EXAMPLES.map((example) => (
          <button
            key={example}
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => {
              setQuestion(example);
              void ask(example);
            }}
          >
            {example}
          </button>
        ))}
      </form>
      {error && (
        <p className="alert" data-tone="critical" role="alert">
          {error}
        </p>
      )}
      {answer && (
        <div className={styles.answer} role="status">
          <p>
            <strong>{answer.understood}</strong>
            {answer.understood && " : "}
            {answer.rule || result.back
              ? result.lit.length
                ? `${result.lit.length} personne${result.lit.length > 1 ? "s" : ""}, dont ${onMap.length} sur la carte.`
                : "personne."
              : answer.text}
            {never > 0 && ` ${never} autre${never > 1 ? "s" : ""} sans aucun échange connu.`}
          </p>
          {answer.paths.length > 0 && (
            <ol className={styles.paths} aria-label="Chemins connus">
              {answer.paths.map((p) => (
                <li key={p.steps.join(">")}>
                  {p.steps.join(" → ")}
                  {p.viaOrganization && <span className="tiny muted"> (par une organisation commune)</span>}
                </li>
              ))}
            </ol>
          )}
          {answer.choices.length > 0 && (
            <div className="cluster" role="group" aria-label="Lequel ?">
              {answer.choices.map((c) => (
                <button key={c.id} type="button" className="btn small" disabled={busy} onClick={() => void ask(question, c.id)}>
                  {c.label}
                  {c.kind === "organization" ? " (organisation)" : c.kind === "mention" ? " (sans fiche)" : ""}
                </button>
              ))}
            </div>
          )}
          {reasoned.length > 0 && (
            <ul className={styles.reasons} aria-label="Pourquoi ces personnes">
              {reasoned.map((p) => (
                <li key={p.id}>
                  <Link href={`/contacts/${p.id}`}>{p.label}</Link>{" "}
                  <span className="tiny muted">
                    {p.detail}
                    {offMap.has(p.id) && " · hors de la carte"}
                  </span>
                </li>
              ))}
            </ul>
          )}
          {outside.length > 0 && (
            <p className="tiny">
              Hors de la carte :{" "}
              {outside.slice(0, 12).map((p, i) => (
                <span key={p.id}>
                  {i > 0 && ", "}
                  <Link href={`/contacts/${p.id}`}>{p.label}</Link>
                </span>
              ))}
              {outside.length > 12 && ` et ${outside.length - 12} de plus`}.
            </p>
          )}
          {answer.note && <p className="tiny muted">{answer.note}</p>}
          <div className="cluster">
            {result.back && (
              <Link className="btn small" href={result.back.href}>
                {result.back.label}
              </Link>
            )}
            <button type="button" className="btn small" onClick={clear}>
              Effacer<span className="sr"> la réponse de la carte</span>
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
