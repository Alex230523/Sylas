"use client";

import Link from "@/components/link";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { readPeriod, SOURCE_LABEL, SOURCES, type Chip, type Plan, type Source } from "@/domains/search/interpret";
import { localDate } from "@/lib/time";
import type { Hit, SearchAnswer, SourceResult } from "@/domains/search/universal";
import { api, ApiError } from "@/components/use-api";
import { submitHandler } from "@/components/forms";
import styles from "./universal-search.module.css";

/**
 * L'écran de la recherche universelle : la question, les filtres compris (chacun se retire, la période et les
 * sources se changent), la réponse courte, puis les résultats par source avec l'extrait et le lien vers l'élément
 * exact. Ce qui n'a pas pu être vérifié est dit à part, et n'est jamais compté comme un résultat.
 */
const STATUS: Record<SourceResult["status"], string> = {
  ok: "",
  partial: "Vérification partielle",
  unavailable: "Impossible de vérifier",
  off: "Non cherché",
};

const PERIODS = [
  { value: "", label: "Toute période" },
  { value: "ce mois-ci", label: "Ce mois-ci" },
  { value: "le mois dernier", label: "Le mois dernier" },
  { value: "ce trimestre", label: "Ce trimestre" },
  { value: "cette année", label: "Cette année" },
  { value: "l'année dernière", label: "L'année dernière" },
];

function without(plan: Plan, chip: Chip): Plan {
  switch (chip.key) {
    case "intent":
      return { ...plan, intent: null, sources: [...SOURCES] };
    case "sources":
      return { ...plan, sources: [...SOURCES] };
    case "terms":
      return { ...plan, terms: [] };
    case "latest":
      return { ...plan, latest: false };
    case "period":
    case "amount":
    case "topic":
    case "reply":
    case "contextId":
      return { ...plan, [chip.key]: null };
    default:
      return plan;
  }
}

function HitItem({ hit }: { hit: Hit }) {
  return (
    <li className={styles.hit}>
      <Link href={hit.href}>{hit.title}</Link>
      <span className="tiny muted">{[hit.date, hit.detail].filter(Boolean).join(" · ")}</span>
      {hit.excerpt && <p className="tiny">{hit.excerpt}</p>}
    </li>
  );
}

export function UniversalSearch({ initialQuery, initial }: { initialQuery: string; initial: SearchAnswer | null }) {
  const router = useRouter();
  const [question, setQuestion] = useState(initialQuery);
  const [result, setResult] = useState<SearchAnswer | null>(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const run = async (q: string, plan?: Plan) => {
    setBusy(true);
    setError("");
    try {
      const params = new URLSearchParams({ q });
      if (plan) params.set("plan", JSON.stringify(plan));
      setResult(await api<SearchAnswer>(`/api/recherche?${params}`));
    } catch (e) {
      // Une panne n'est pas « aucun résultat » : on le dit comme tel, et l'écran garde la question.
      setResult(null);
      setError(e instanceof ApiError ? e.message : "La recherche n'a pas pu se faire.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      <form
        className={`cluster ${styles.ask}`}
        role="search"
        onSubmit={submitHandler(async () => {
          router.replace(`/recherche?q=${encodeURIComponent(question)}`);
          await run(question);
        })}
      >
        <label className={`field ${styles.field}`}>
          <span>Rechercher ou poser une question</span>
          <input
            className="input"
            name="q"
            value={question}
            maxLength={300}
            onChange={(e) => setQuestion(e.target.value)}
            autoComplete="off"
          />
        </label>
        <button type="submit" className="btn primary" disabled={!question.trim() || busy}>
          Poser la question
        </button>
      </form>
      {busy && (
        <p className="tiny muted" role="status">
          Recherche…
        </p>
      )}
      {error && (
        <p className="tiny link-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          <section className="panel stack" aria-label="Filtres compris">
            <ul className={`cluster ${styles.chips}`} aria-label="Filtres compris">
              {result.chips.map((chip) => (
                <li key={chip.key} className="chip">
                  {chip.label}
                  <button type="button" className="btn small" onClick={() => void run(question, without(result.plan, chip))}>
                    Retirer<span className="sr"> le filtre : {chip.label}</span>
                  </button>
                </li>
              ))}
              {!result.chips.length && <li className="tiny muted">Aucun filtre : tout est cherché.</li>}
            </ul>
            <div className="cluster">
              <fieldset className={`cluster ${styles.sources}`}>
                <legend className="tiny">Chercher dans</legend>
                {SOURCES.map((s) => (
                  <label key={s} className="cluster tiny">
                    <input
                      type="checkbox"
                      checked={result.plan.sources.includes(s)}
                      onChange={(e) => {
                        const next: Source[] = e.target.checked ? [...result.plan.sources, s] : result.plan.sources.filter((x) => x !== s);
                        if (next.length) void run(question, { ...result.plan, sources: next });
                      }}
                    />{" "}
                    {SOURCE_LABEL[s]}
                  </label>
                ))}
              </fieldset>
              <label className="cluster tiny">
                Période
                <select
                  className="select small"
                  value={PERIODS.find((p) => p.value === result.plan.period?.label)?.value ?? (result.plan.period ? "autre" : "")}
                  onChange={(e) => {
                    const value = e.target.value;
                    // Une période choisie se lit comme dans une question : mêmes bornes, en jours de Bruxelles.
                    const period = value ? (readPeriod(value, localDate())?.period ?? null) : null;
                    void run(question, { ...result.plan, period });
                  }}
                >
                  {PERIODS.map((p) => (
                    <option key={p.value} value={p.value}>
                      {p.label}
                    </option>
                  ))}
                  {result.plan.period && !PERIODS.some((p) => p.value === result.plan.period?.label) && (
                    <option value="autre">{result.plan.period.label}</option>
                  )}
                </select>
              </label>
            </div>
          </section>
          <p className={styles.answer} role="status">
            {result.answer}
          </p>
          {result.sources.map((s) => (
            <section key={s.source} className="panel stack" aria-labelledby={`r-${s.source}`}>
              <h2 id={`r-${s.source}`} className="lbl">
                <span>
                  {SOURCE_LABEL[s.source]} ({s.hits.length})
                </span>
                {STATUS[s.status] && <span className="chip">{STATUS[s.status]}</span>}
              </h2>
              {s.note && <p className="tiny muted">{s.note}</p>}
              {s.hits.length ? (
                <ul className={styles.hits}>
                  {s.hits.map((h) => (
                    <HitItem key={h.id} hit={h} />
                  ))}
                </ul>
              ) : (
                s.status === "ok" && <p className="tiny muted">Aucun résultat.</p>
              )}
              {s.unsure.length > 0 && (
                <div>
                  <h3 className="tiny">À vérifier (non comptés)</h3>
                  <ul className={styles.hits}>
                    {s.unsure.map((h) => (
                      <HitItem key={h.id} hit={h} />
                    ))}
                  </ul>
                </div>
              )}
            </section>
          ))}
        </>
      )}
    </div>
  );
}
