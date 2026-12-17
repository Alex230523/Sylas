"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Méga hub : brancher une application (adresse + clé SYLAS créée
 * dans l'application) et GitHub (jeton en lecture seule + dépôts). SYLAS
 * essaie la clé avant de l'enregistrer.
 */
export function ConnectAppForm({ contexts }: { contexts: { id: string; label: string }[] }) {
  const { busy, error, notice, run, setNotice } = useAction();
  return (
    <form
      method="post"
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        let name = "";
        const ok = await run(async () => {
          const context = String(data.get("contextId") ?? "");
          name = (
            await api<{ appName: string }>("/api/hub/apps", {
              body: {
                baseUrl: String(data.get("baseUrl") ?? ""),
                apiKey: String(data.get("apiKey") ?? ""),
                ...(context ? { contextId: context } : {}),
              },
            })
          ).appName;
        });
        if (ok) {
          form.reset();
          setNotice(`${name} est branchée : première lecture dans la minute.`);
        }
      })}
    >
      <label className="field">
        <span>Adresse de l&apos;application</span>
        <input className="input" name="baseUrl" type="url" required placeholder="https://app.example.test" />
      </label>
      <label className="field">
        <span>Clé SYLAS (créée dans l&apos;application)</span>
        <input className="input" name="apiKey" type="password" required autoComplete="off" placeholder="sylas_app_…" />
      </label>
      <label className="field">
        <span>Contexte</span>
        <select className="select" name="contextId" defaultValue="">
          <option value="">Selon l&apos;application</option>
          {contexts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn primary" disabled={busy}>
          Brancher l&apos;application
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

export function GithubForm({ repos }: { repos: string[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/hub/github", {
              body: {
                token: String(data.get("token") ?? ""),
                repos: String(data.get("repos") ?? "")
                  .split(/[\s,]+/)
                  .map((r) => r.trim())
                  .filter(Boolean),
              },
            }),
          "GitHub branché : première lecture dans la minute.",
        );
        if (ok) (form.elements.namedItem("token") as HTMLInputElement).value = "";
      })}
    >
      <label className="field">
        <span>Dépôts suivis (propriétaire/dépôt, un par ligne)</span>
        <textarea
          className="input textarea"
          name="repos"
          required
          rows={3}
          defaultValue={repos.join("\n")}
          placeholder="Alex230523/sylas"
        />
      </label>
      <label className="field">
        <span>Jeton GitHub « fine-grained » en lecture seule</span>
        <input className="input" name="token" type="password" required minLength={20} autoComplete="off" placeholder="github_pat_…" />
      </label>
      <div className="cluster">
        <button type="submit" className="btn" disabled={busy}>
          {repos.length ? "Mettre à jour" : "Brancher GitHub"}
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}
