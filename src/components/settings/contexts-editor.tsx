"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHandler } from "../forms";
import { api } from "../use-api";

type ContextRow = { id: string; label: string; color: string; archived: boolean };

/** Édition des contextes : nom, couleur de pastille, archivage, création. */
export function ContextsEditor({ contexts }: { contexts: ContextRow[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  /** Exécute un appel ; retourne true s'il a réussi (pour vider un formulaire). */
  const run = async (work: () => Promise<unknown>): Promise<boolean> => {
    setBusy(true);
    setError("");
    try {
      await work();
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="stack">
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
      <div className="table-wrap">
        <table className="table">
          <caption className="sr">Contextes</caption>
          <thead>
            <tr>
              <th scope="col">Nom</th>
              <th scope="col">Couleur</th>
              <th scope="col">Identifiant</th>
              <th scope="col">
                <span className="sr">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {contexts.map((c) => (
              <tr key={c.id} className={c.archived ? "muted" : undefined}>
                <td>
                  <form
                    className="cluster"
                    onSubmit={submitHandler((form) =>
                      run(() => api(`/api/contexts/${c.id}`, { method: "PATCH", body: { label: String(form.get("label") ?? "") } })),
                    )}
                  >
                    <label className="sr" htmlFor={`label-${c.id}`}>
                      Nom du contexte {c.label}
                    </label>
                    <input
                      id={`label-${c.id}`}
                      className="input"
                      name="label"
                      defaultValue={c.label}
                      maxLength={60}
                      required
                      style={{ maxWidth: 240 }}
                    />
                    <button type="submit" className="btn small" disabled={busy}>
                      Renommer
                    </button>
                  </form>
                </td>
                <td>
                  <label className="sr" htmlFor={`color-${c.id}`}>
                    Couleur de {c.label}
                  </label>
                  <input
                    id={`color-${c.id}`}
                    type="color"
                    defaultValue={c.color}
                    disabled={busy}
                    onChange={(e) => {
                      const color = e.target.value;
                      void run(() => api(`/api/contexts/${c.id}`, { method: "PATCH", body: { color } }));
                    }}
                    style={{ width: 44, height: 44, background: "transparent", border: 0 }}
                  />
                </td>
                <td className="mono tiny">{c.id}</td>
                <td>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() => run(() => api(`/api/contexts/${c.id}`, { method: "PATCH", body: { archived: !c.archived } }))}
                  >
                    {c.archived ? "Réactiver" : "Archiver"}
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <form
        className="cluster"
        onSubmit={submitHandler(async (data, form) => {
          const created = await run(() =>
            api("/api/contexts", {
              body: {
                id: String(data.get("id") ?? ""),
                label: String(data.get("label") ?? ""),
                color: String(data.get("color") ?? "#8a8a93"),
              },
            }),
          );
          if (created) form.reset();
        })}
      >
        <label className="field">
          <span>Nouveau contexte</span>
          <input className="input" name="label" required maxLength={60} placeholder="Streameo" />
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
            placeholder="streameo"
          />
        </label>
        <label className="field">
          <span>Couleur</span>
          <input name="color" type="color" defaultValue="#8a8a93" style={{ width: 44, height: 44, background: "transparent", border: 0 }} />
        </label>
        <button type="submit" className="btn primary" disabled={busy} style={{ alignSelf: "flex-end" }}>
          Créer
        </button>
      </form>
    </div>
  );
}
