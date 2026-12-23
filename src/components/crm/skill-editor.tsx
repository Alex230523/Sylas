"use client";

import type { Skill } from "@/domains/crm/skills";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** Les compétences d'une fiche (Communication V7, étape 09D) : renseignées ou confirmées, propres à SYLAS. */
export function SkillEditor({ personId, skills }: { personId: string; skills: Skill[] }) {
  const { busy, error, notice, run } = useAction();
  const decide = (id: string, decision: string) => run(() => api(`/api/contacts/competences/${id}`, { body: { decision } }));
  return (
    <div className="stack">
      {skills.length === 0 ? (
        <p className="empty">Aucune compétence notée.</p>
      ) : (
        <ul className="list" style={{ gap: 6 }}>
          {skills.map((s) => (
            <li key={s.id} className="row" style={{ flexWrap: "wrap" }}>
              <span>
                {s.label}
                <span className="tiny muted">
                  {" "}
                  · {s.suggested ? "à valider" : s.confirmedOn ? `confirmée le ${s.confirmedOn}` : "renseignée, pas confirmée"}
                  {s.domain && ` · ${s.domain}`}
                  {s.context && ` · ${s.context}`}
                </span>
              </span>
              <span className="cluster">
                {s.suggested ? (
                  <>
                    <button type="button" className="btn small" disabled={busy} onClick={() => decide(s.id, "accept")}>
                      Accepter<span className="sr"> {s.label}</span>
                    </button>
                    <button type="button" className="btn small" disabled={busy} onClick={() => decide(s.id, "reject")}>
                      Écarter<span className="sr"> {s.label}</span>
                    </button>
                  </>
                ) : (
                  <>
                    {!s.confirmedOn && (
                      <button type="button" className="btn small" disabled={busy} onClick={() => decide(s.id, "confirm")}>
                        Confirmer<span className="sr"> {s.label}</span>
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn small danger"
                      disabled={busy}
                      onClick={() =>
                        window.confirm(`Retirer « ${s.label} » de cette fiche ?`) &&
                        run(() => api(`/api/contacts/competences/${s.id}`, { method: "DELETE" }))
                      }
                    >
                      Retirer<span className="sr"> {s.label}</span>
                    </button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <details>
        <summary className="tiny" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
          Ajouter une compétence
        </summary>
        <form
          className="stack"
          aria-label="Ajouter une compétence"
          onSubmit={submitHandler(async (data, form) => {
            const ok = await run(
              () =>
                api("/api/contacts/competences", {
                  body: {
                    personId,
                    label: String(data.get("label")),
                    domain: String(data.get("domain") ?? ""),
                    context: String(data.get("context") ?? ""),
                    confirmed: data.get("confirmed") === "on",
                  },
                }),
              "Compétence notée.",
            );
            if (ok) form.reset();
          })}
        >
          <div className="form-grid">
            <label className="field">
              <span>Compétence</span>
              <input className="input" name="label" required minLength={2} maxLength={80} placeholder="Levée de fonds" autoComplete="off" />
            </label>
            <label className="field">
              <span>Domaine (facultatif)</span>
              <input className="input" name="domain" maxLength={60} placeholder="Associatif" autoComplete="off" />
            </label>
            <label className="field">
              <span>D&apos;où tu le sais (facultatif)</span>
              <input className="input" name="context" maxLength={200} autoComplete="off" />
            </label>
          </div>
          <label className="cluster" style={{ minHeight: 44 }}>
            <input type="checkbox" name="confirmed" /> Confirmée : la personne te l&apos;a dit, ou tu l&apos;as vu
          </label>
          <div>
            <button type="submit" className="btn small" disabled={busy}>
              Ajouter
            </button>
          </div>
        </form>
      </details>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
