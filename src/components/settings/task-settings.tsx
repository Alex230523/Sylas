"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Tâches : catégories du menu déroulant, modèles de préparation
 * et de suivi, échéances récurrentes.
 */
type Option = { id: string; label: string };

export function CategoriesEditor({ categories }: { categories: (Option & { archived: boolean })[] }) {
  const { busy, error, run } = useAction();
  return (
    <div className="stack">
      <Feedback error={error} />
      <ul className="list" style={{ gap: 8 }}>
        {categories.map((c) => (
          <li key={c.id} className="row" style={{ alignItems: "center" }}>
            <form
              className="cluster"
              onSubmit={submitHandler((data) =>
                run(() => api(`/api/task-categories/${c.id}`, { method: "PATCH", body: { label: String(data.get("label") ?? "") } })),
              )}
            >
              <label className="sr" htmlFor={`cat-${c.id}`}>
                Nom de la catégorie {c.label}
              </label>
              <input
                id={`cat-${c.id}`}
                className="input"
                name="label"
                defaultValue={c.label}
                required
                maxLength={60}
                style={{ maxWidth: 220 }}
              />
              <button type="submit" className="btn small" disabled={busy}>
                Renommer
              </button>
            </form>
            <button
              type="button"
              className="btn small"
              disabled={busy}
              onClick={() => void run(() => api(`/api/task-categories/${c.id}`, { method: "PATCH", body: { archived: !c.archived } }))}
            >
              {c.archived ? "Réactiver" : "Archiver"}
              <span className="sr"> {c.label}</span>
            </button>
          </li>
        ))}
      </ul>
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        onSubmit={submitHandler(async (data, form) => {
          const ok = await run(() =>
            api("/api/task-categories", { body: { id: String(data.get("id") ?? ""), label: String(data.get("label") ?? "") } }),
          );
          if (ok) form.reset();
        })}
      >
        <label className="field">
          <span>Nouvelle catégorie</span>
          <input className="input" name="label" required maxLength={60} placeholder="Lectures" />
        </label>
        <label className="field">
          <span>Identifiant</span>
          <input
            className="input"
            name="id"
            required
            pattern="[a-z0-9]+(-[a-z0-9]+)*"
            minLength={2}
            maxLength={40}
            placeholder="lectures"
          />
        </label>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter
        </button>
      </form>
    </div>
  );
}

export type TemplateData = {
  id: string;
  name: string;
  keywords: string[];
  contextId: string | null;
  enabled: boolean;
  steps: { title: string; offsetDays: number; importance: number }[];
};

function offsetLabel(days: number): string {
  if (days === 0) return "le jour même";
  return days < 0 ? `J${days}` : `J+${days}`;
}

export function TemplatesEditor({ templates, contexts }: { templates: TemplateData[]; contexts: Option[] }) {
  const { busy, error, notice, run } = useAction();
  const [steps, setSteps] = useState([{ title: "", offsetDays: -1 }]);
  return (
    <div className="stack">
      <Feedback error={error} notice={notice} />
      <ul className="list">
        {templates.map((t) => (
          <li key={t.id} className="stack" style={{ gap: 6 }}>
            <div className="row" style={{ alignItems: "center" }}>
              <strong style={{ fontWeight: 500 }}>{t.name}</strong>
              <span className="cluster">
                <button
                  type="button"
                  className="btn small"
                  aria-pressed={t.enabled}
                  disabled={busy}
                  onClick={() => void run(() => api(`/api/task-templates/${t.id}`, { method: "PATCH", body: { enabled: !t.enabled } }))}
                >
                  {t.enabled ? "Actif" : "Coupé"}
                  <span className="sr"> : modèle {t.name}</span>
                </button>
                <button
                  type="button"
                  className="btn small danger"
                  disabled={busy}
                  onClick={() => void run(() => api(`/api/task-templates/${t.id}`, { method: "DELETE" }), "Modèle supprimé.")}
                >
                  Supprimer<span className="sr"> le modèle {t.name}</span>
                </button>
              </span>
            </div>
            <p className="tiny muted">
              Si le titre contient {t.keywords.length ? t.keywords.map((k) => `« ${k} »`).join(" ou ") : "n'importe quoi"}
              {t.contextId ? ` (contexte ${contexts.find((c) => c.id === t.contextId)?.label ?? t.contextId})` : ""} :{" "}
              {t.steps.map((s) => `${s.title} (${offsetLabel(s.offsetDays)})`).join(" · ")}
            </p>
          </li>
        ))}
      </ul>
      <form
        className="stack"
        onSubmit={submitHandler(async (data, form) => {
          const ok = await run(
            () =>
              api("/api/task-templates", {
                body: {
                  name: String(data.get("name") ?? ""),
                  keywords: String(data.get("keywords") ?? "")
                    .split(",")
                    .map((k) => k.trim())
                    .filter(Boolean),
                  contextId: String(data.get("contextId") ?? "") || null,
                  enabled: true,
                  steps: steps.filter((s) => s.title.trim()).map((s) => ({ title: s.title.trim(), offsetDays: s.offsetDays })),
                },
              }),
            "Modèle créé.",
          );
          if (ok) {
            form.reset();
            setSteps([{ title: "", offsetDays: -1 }]);
          }
        })}
      >
        <h3 className="mono tiny muted">Nouveau modèle</h3>
        <div className="form-grid">
          <label className="field">
            <span>Nom</span>
            <input className="input" name="name" required maxLength={80} placeholder="Voyage" />
          </label>
          <label className="field">
            <span>Mots-clés (séparés par des virgules)</span>
            <input className="input" name="keywords" maxLength={300} placeholder="vol, voyage" />
          </label>
          <label className="field">
            <span>Contexte exigé</span>
            <select className="select" name="contextId" defaultValue="">
              <option value="">Aucun</option>
              {contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        {steps.map((step, index) => (
          <div key={index} className="form-grid">
            <label className="field">
              <span>Étape {index + 1}</span>
              <input
                className="input"
                value={step.title}
                maxLength={200}
                onChange={(e) => setSteps((all) => all.map((s, i) => (i === index ? { ...s, title: e.target.value } : s)))}
              />
            </label>
            <label className="field">
              <span>Jours par rapport à l&apos;événement</span>
              <input
                className="input"
                type="number"
                min={-60}
                max={60}
                value={step.offsetDays}
                onChange={(e) => setSteps((all) => all.map((s, i) => (i === index ? { ...s, offsetDays: Number(e.target.value) } : s)))}
              />
            </label>
          </div>
        ))}
        <div className="cluster">
          <button
            type="button"
            className="btn small"
            onClick={() => setSteps((all) => [...all, { title: "", offsetDays: 1 }])}
            disabled={steps.length >= 20}
          >
            + Étape
          </button>
          <button type="submit" className="btn primary" disabled={busy}>
            Créer le modèle
          </button>
        </div>
        <p className="tiny muted">
          -3 = trois jours avant (préparation), +1 = le lendemain (suivi). Appliqué aux événements des 14 prochains jours.
        </p>
      </form>
    </div>
  );
}

export type DeadlineData = {
  id: string;
  title: string;
  recurrenceLabel: string;
  nextDueOn: string | null;
  leadDays: number;
  contextLabel: string | null;
};

const RULES = [
  { value: "FREQ=YEARLY", label: "Chaque année" },
  { value: "FREQ=MONTHLY", label: "Chaque mois" },
  { value: "FREQ=MONTHLY;INTERVAL=3", label: "Chaque trimestre" },
  { value: "FREQ=YEARLY;INTERVAL=2", label: "Tous les 2 ans" },
  { value: "FREQ=YEARLY;INTERVAL=5", label: "Tous les 5 ans" },
  { value: "FREQ=YEARLY;INTERVAL=10", label: "Tous les 10 ans" },
];

export function DeadlinesEditor({
  deadlines,
  contexts,
  categories,
  suggestions,
}: {
  deadlines: DeadlineData[];
  contexts: Option[];
  categories: Option[];
  suggestions: readonly string[];
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      <Feedback error={error} notice={notice} />
      {deadlines.length === 0 ? (
        <p className="empty">
          Aucune échéance récurrente. Ajoute les obligations qui reviennent, avec leur VRAIE date (SYLAS n&apos;invente aucune date légale).
        </p>
      ) : (
        <ul className="list" style={{ gap: 8 }}>
          {deadlines.map((d) => (
            <li key={d.id} className="row" style={{ alignItems: "center" }}>
              <span>
                {d.title}
                <span className="tiny mono muted">
                  {" "}
                  · {d.recurrenceLabel} · prochaine : {d.nextDueOn ?? "—"} · tâche {d.leadDays} j avant
                  {d.contextLabel ? ` · ${d.contextLabel}` : ""}
                </span>
              </span>
              <button
                type="button"
                className="btn small danger"
                disabled={busy}
                onClick={() => void run(() => api(`/api/recurring-deadlines/${d.id}`, { method: "DELETE" }), "Échéance supprimée.")}
              >
                Supprimer<span className="sr"> {d.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="stack"
        onSubmit={submitHandler(async (data, form) => {
          const ok = await run(
            () =>
              api("/api/recurring-deadlines", {
                body: {
                  title: String(data.get("title") ?? ""),
                  firstDueOn: String(data.get("firstDueOn") ?? ""),
                  recurrence: String(data.get("recurrence")),
                  leadDays: Number(data.get("leadDays")),
                  contextId: String(data.get("contextId") ?? "") || null,
                  categoryId: String(data.get("categoryId") ?? "") || null,
                },
              }),
            "Échéance enregistrée.",
          );
          if (ok) form.reset();
        })}
      >
        <h3 className="mono tiny muted">Nouvelle échéance</h3>
        <div className="form-grid">
          <label className="field">
            <span>Intitulé</span>
            <input className="input" name="title" required maxLength={200} list="deadline-suggestions" />
            <datalist id="deadline-suggestions">
              {suggestions.map((s) => (
                <option key={s} value={s} />
              ))}
            </datalist>
          </label>
          <label className="field">
            <span>Prochaine échéance</span>
            <input className="input" type="date" name="firstDueOn" required />
          </label>
          <label className="field">
            <span>Rythme</span>
            <select className="select" name="recurrence" defaultValue="FREQ=YEARLY">
              {RULES.map((r) => (
                <option key={r.value} value={r.value}>
                  {r.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Tâche créée (jours avant)</span>
            <input className="input" type="number" name="leadDays" min={0} max={365} defaultValue={21} required />
          </label>
          <label className="field">
            <span>Contexte</span>
            <select className="select" name="contextId" defaultValue="">
              <option value="">Aucun</option>
              {contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Catégorie</span>
            <select className="select" name="categoryId" defaultValue="">
              <option value="">Aucune</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div>
          <button type="submit" className="btn primary" disabled={busy}>
            Ajouter l&apos;échéance
          </button>
        </div>
      </form>
    </div>
  );
}
