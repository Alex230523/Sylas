"use client";

import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Les règles d'un agent, action par action (ADR 0050) : la règle de SYLAS
 * par défaut, ou un écart choisi par Alex. Une action interdite aux agents
 * n'apparaît pas : aucun écart ne l'ouvre.
 */
export type RuleRow = {
  name: string;
  module: string;
  summary: string;
  base: "autonomous" | "validation";
  override: "autonomous" | "validation" | "forbidden" | null;
};

const LABELS = { autonomous: "Seul", validation: "Sur validation", forbidden: "Interdit" } as const;

export function AgentRules({ agentId, agentName, rules }: { agentId: string; agentName: string; rules: RuleRow[] }) {
  const { busy, error, notice, run } = useAction();
  if (!rules.length) return null;
  const changed = rules.filter((r) => r.override !== null).length;
  return (
    <details>
      <summary>
        Règles par action<span className="sr"> de {agentName}</span> ({rules.length}
        {changed ? `, ${changed} changée${changed > 1 ? "s" : ""}` : ""})
      </summary>
      <Feedback error={error} notice={notice} />
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Action</th>
              <th scope="col">Règle</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.name}>
                <td>
                  {r.summary}
                  <br />
                  <span className="tiny mono muted">{r.name}</span>
                </td>
                <td>
                  <select
                    className="select"
                    aria-label={`Règle pour ${r.name}`}
                    value={r.override ?? "default"}
                    disabled={busy}
                    onChange={(e) => {
                      const value = e.target.value;
                      void run(
                        () =>
                          api(`/api/agents/${agentId}/regles`, {
                            method: "PUT",
                            body: { action: r.name, policy: value === "default" ? null : value },
                          }),
                        "Règle enregistrée.",
                      );
                    }}
                  >
                    <option value="default">Par défaut : {LABELS[r.base].toLowerCase()}</option>
                    <option value="autonomous">{LABELS.autonomous}</option>
                    <option value="validation">{LABELS.validation}</option>
                    <option value="forbidden">{LABELS.forbidden}</option>
                  </select>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
