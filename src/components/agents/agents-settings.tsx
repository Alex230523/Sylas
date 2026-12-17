"use client";

import { useState } from "react";
import { formatAgo } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { AgentRules, type RuleRow } from "./agent-rules";

/**
 * Réglages › Agents (lot 17) : créer un agent (le jeton n'est montré qu'une
 * fois), ses modules, son débit, sa durée ; ses règles action par action ;
 * son journal ; la révocation, et l'arrêt général.
 */
export type ModuleOption = { id: string; label: string };
export type CallRow = { at: string; kind: "read" | "action"; name: string; outcome: string };
export type AgentRow = {
  id: string;
  name: string;
  client: string;
  clientLabel: string;
  hint: string;
  modules: string[];
  perMinute: number;
  perDay: number;
  expiresAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
  expired: boolean;
  rules: RuleRow[];
  calls: CallRow[];
};

const DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Brussels" });
const CLIENTS = [
  ["claude-desktop", "Claude Desktop"],
  ["claude-code", "Claude Code"],
  ["chatgpt", "ChatGPT"],
  ["dot", "Dot"],
  ["autre", "Autre"],
] as const;

function ModuleChoices({ modules, current, idPrefix }: { modules: ModuleOption[]; current: string[]; idPrefix: string }) {
  return (
    <fieldset className="stack" style={{ gap: 6 }}>
      <legend className="tiny soft">Modules ouverts (santé, journal et finances ne le sont jamais)</legend>
      <div className="cluster">
        {modules.map((m) => (
          <label key={m.id} className="check" htmlFor={`${idPrefix}-${m.id}`}>
            <input type="checkbox" id={`${idPrefix}-${m.id}`} name="modules" value={m.id} defaultChecked={current.includes(m.id)} />
            <span>{m.label}</span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

const numberOf = (data: FormData, key: string) => Number(data.get(key) ?? 0);

export function PauseAgents({ paused }: { paused: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 8 }}>
      <p>
        {paused
          ? "Arrêt général en cours : aucun agent ne lit ni n'agit, l'assistant de SYLAS compris."
          : "Les agents actifs lisent et agissent selon leurs règles."}
      </p>
      <div>
        <button
          type="button"
          className={paused ? "btn primary" : "btn danger"}
          disabled={busy}
          onClick={() =>
            void run(() => api("/api/agents/arret", { body: { paused: !paused } }), paused ? "Agents repris." : "Agents arrêtés.")
          }
        >
          {paused ? "Reprendre les agents" : "Arrêter tous les agents"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

export function AgentsSettings({ agents, modules, apiUrl }: { agents: AgentRow[]; modules: ModuleOption[]; apiUrl: string }) {
  const { busy, error, notice, run } = useAction();
  const [token, setToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const label = (id: string) => modules.find((m) => m.id === id)?.label ?? id;

  return (
    <div className="stack">
      <Feedback error={error} notice={notice} />
      {token && (
        <div className="alert" role="status">
          <p style={{ marginBottom: 8 }}>
            Agent créé. Voici son jeton : il ne sera <strong>plus jamais affiché</strong>. Adresse de l&apos;API :{" "}
            <code className="mono">{apiUrl}</code>
          </p>
          <code className="mono token">{token}</code>
          <div className="cluster" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn small"
              onClick={async () => {
                await navigator.clipboard.writeText(token);
                setCopied(true);
              }}
            >
              {copied ? "Copié" : "Copier le jeton"}
            </button>
            <button type="button" className="btn small" onClick={() => setToken(null)}>
              J&apos;ai rangé le jeton
            </button>
          </div>
        </div>
      )}

      {agents.length > 0 && (
        <ul className="list" aria-label="Agents">
          {agents.map((a) => (
            <li key={a.id} className="stack" style={{ gap: 8 }}>
              <div className="row" style={{ alignItems: "center" }}>
                <span>
                  <strong>{a.name}</strong>{" "}
                  <span className="tiny mono muted">
                    {a.clientLabel} · …{a.hint}
                  </span>
                  <span className="tiny mono muted">
                    {" "}
                    · {a.revoked ? "révoqué" : a.expired ? "expiré" : `jusqu'au ${DAY.format(new Date(a.expiresAt))}`} · utilisé{" "}
                    {formatAgo(a.lastUsedAt)}
                  </span>
                  <br />
                  <span className="tiny soft">
                    {a.modules.length ? a.modules.map(label).join(", ") : "aucun module"} · {a.perMinute}/min, {a.perDay}/jour
                  </span>
                </span>
                {!a.revoked && (
                  <button
                    type="button"
                    className="btn small danger"
                    disabled={busy}
                    onClick={() => {
                      if (!window.confirm(`Révoquer ${a.name} ? Son jeton ne vaudra plus rien.`)) return;
                      void run(() => api(`/api/agents/${a.id}`, { method: "DELETE" }), "Agent révoqué.");
                    }}
                  >
                    Révoquer<span className="sr"> {a.name}</span>
                  </button>
                )}
              </div>
              {!a.revoked && (
                <details>
                  <summary>Modules, débit et durée</summary>
                  <form
                    className="stack"
                    style={{ gap: 8, marginTop: 8 }}
                    onSubmit={submitHandler((data) =>
                      run(
                        () =>
                          api(`/api/agents/${a.id}`, {
                            method: "PATCH",
                            body: {
                              modules: data.getAll("modules").map(String),
                              perMinute: numberOf(data, "perMinute"),
                              perDay: numberOf(data, "perDay"),
                              ...(data.get("validDays") ? { validDays: numberOf(data, "validDays") } : {}),
                            },
                          }),
                        "Agent modifié.",
                      ),
                    )}
                  >
                    <ModuleChoices modules={modules} current={a.modules} idPrefix={`a-${a.id}`} />
                    <Limits perMinute={a.perMinute} perDay={a.perDay} renew />
                    <div>
                      <button type="submit" className="btn small" disabled={busy}>
                        Enregistrer<span className="sr"> {a.name}</span>
                      </button>
                    </div>
                  </form>
                </details>
              )}
              {!a.revoked && <AgentRules agentId={a.id} agentName={a.name} rules={a.rules} />}
              <AgentJournal calls={a.calls} name={a.name} />
            </li>
          ))}
        </ul>
      )}

      <form
        className="stack"
        aria-label="Créer un agent"
        onSubmit={submitHandler(async (data, form) => {
          let created = "";
          const ok = await run(async () => {
            created = (
              await api<{ token: string }>("/api/agents", {
                body: {
                  name: String(data.get("name") ?? ""),
                  client: String(data.get("client") ?? "claude-desktop"),
                  modules: data.getAll("modules").map(String),
                  perMinute: numberOf(data, "perMinute"),
                  perDay: numberOf(data, "perDay"),
                  validDays: numberOf(data, "validDays"),
                },
              })
            ).token;
          });
          if (ok) {
            setCopied(false);
            setToken(created);
            form.reset();
          }
        })}
      >
        <div className="cluster">
          <label className="field" style={{ flex: "1 1 220px" }}>
            <span>Nom de l&apos;agent</span>
            <input className="input" name="name" required maxLength={60} placeholder="Claude Desktop du Mac" />
          </label>
          <label className="field">
            <span>Application</span>
            <select className="select" name="client" defaultValue="claude-desktop">
              {CLIENTS.map(([id, text]) => (
                <option key={id} value={id}>
                  {text}
                </option>
              ))}
            </select>
          </label>
        </div>
        <ModuleChoices modules={modules} current={["taches", "agenda", "notes"]} idPrefix="new" />
        <Limits perMinute={20} perDay={300} validDays={90} />
        <div>
          <button type="submit" className="btn primary" disabled={busy}>
            Créer l&apos;agent
          </button>
        </div>
      </form>
    </div>
  );
}

function Limits({ perMinute, perDay, validDays, renew }: { perMinute: number; perDay: number; validDays?: number; renew?: boolean }) {
  return (
    <div className="cluster">
      <label className="field">
        <span>Appels par minute</span>
        <input className="input" type="number" name="perMinute" min={1} max={120} defaultValue={perMinute} required />
      </label>
      <label className="field">
        <span>Appels par jour</span>
        <input className="input" type="number" name="perDay" min={1} max={5000} defaultValue={perDay} required />
      </label>
      <label className="field">
        <span>{renew ? "Prolonger de (jours, facultatif)" : "Valable (jours)"}</span>
        <input className="input" type="number" name="validDays" min={1} max={365} defaultValue={validDays} required={!renew} />
      </label>
    </div>
  );
}

const OUTCOMES: Record<string, string> = { ok: "fait", proposed: "proposé", denied: "refusé", limited: "freiné", error: "erreur" };

function AgentJournal({ calls, name }: { calls: CallRow[]; name: string }) {
  if (!calls.length) return <p className="tiny soft">Aucun appel pour l&apos;instant.</p>;
  return (
    <details>
      <summary>
        Journal<span className="sr"> de {name}</span> ({calls.length} derniers appels)
      </summary>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th scope="col">Quand</th>
              <th scope="col">Quoi</th>
              <th scope="col">Issue</th>
            </tr>
          </thead>
          <tbody>
            {calls.map((c, i) => (
              <tr key={i}>
                <td>{formatAgo(c.at)}</td>
                <td className="mono">
                  {c.kind === "read" ? "lecture" : "action"} · {c.name}
                </td>
                <td>{OUTCOMES[c.outcome] ?? c.outcome}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}
