"use client";

import { useRouter } from "next/navigation";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Maison et Streameo (lot 9) : brancher Home Assistant (le jeton
 * est essayé avant d'être gardé, jamais réaffiché), choisir les scènes des
 * règles et les boîtes de la réponse automatique, l'adresse de Streameo.
 */
export type Choice = { id: string; label: string };

export function HomeAssistantForm({
  connected,
  baseUrl,
  publicUrl,
}: {
  connected: boolean;
  baseUrl: string | null;
  publicUrl: string | null;
}) {
  const { busy, error, notice, run, setNotice } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        let result = { version: "", entities: 0 };
        const ok = await run(async () => {
          result = await api<{ version: string; entities: number }>("/api/maison/home-assistant", {
            body: {
              baseUrl: String(data.get("baseUrl") ?? "").trim() || undefined,
              publicUrl: String(data.get("publicUrl") ?? "").trim() || null,
              token: String(data.get("token") ?? "").trim(),
            },
          });
        });
        if (ok) {
          form.reset();
          setNotice(`Home Assistant ${result.version} branché : ${result.entities} appareils lus.`);
        }
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Adresse de Home Assistant sur le NAS</span>
          <input className="input mono" name="baseUrl" type="url" defaultValue={baseUrl ?? "http://homeassistant:8123"} />
        </label>
        <label className="field">
          <span>Adresse ouverte dans le navigateur (facultatif)</span>
          <input
            className="input mono"
            name="publicUrl"
            type="url"
            defaultValue={publicUrl ?? ""}
            placeholder="https://nas.exemple.ts.net:8040"
          />
        </label>
        <label className="field">
          <span>Jeton d&apos;accès longue durée</span>
          <input className="input mono" name="token" type="password" autoComplete="off" required minLength={20} maxLength={1000} />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {connected ? "Remplacer le jeton" : "Brancher Home Assistant"}
        </button>
      </div>
    </form>
  );
}

export function HomeAssistantDisconnect() {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() =>
          window.confirm("Débrancher Home Assistant ? Le jeton et la copie de la maison seront effacés.") &&
          void run(async () => {
            await api("/api/maison/home-assistant", { method: "DELETE" });
            router.refresh();
          })
        }
      >
        Débrancher Home Assistant
      </button>
      <Feedback error={error} />
    </>
  );
}

function SceneSelect({ label, name, scenes, value }: { label: string; name: string; scenes: Choice[]; value: string | null }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select className="select" name={name} defaultValue={value ?? ""}>
        <option value="">Aucune</option>
        {scenes.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function HomeRuleSettings({
  scenes,
  mailboxes,
  settings,
}: {
  scenes: Choice[];
  mailboxes: Choice[];
  settings: {
    movieScene: string | null;
    movieEndScene: string | null;
    awayScene: string | null;
    backScene: string | null;
    awayMailboxes: string[];
    awayMessage: string;
  };
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const scene = (name: string) => String(data.get(name) ?? "") || null;
        await run(
          () =>
            api("/api/maison/reglages", {
              method: "PATCH",
              body: {
                movieScene: scene("movieScene"),
                movieEndScene: scene("movieEndScene"),
                awayScene: scene("awayScene"),
                backScene: scene("backScene"),
                awayMailboxes: data.getAll("awayMailboxes").map(String),
                awayMessage: String(data.get("awayMessage") ?? "").trim() || null,
              },
            }),
          "Réglages enregistrés.",
        );
      })}
    >
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="lbl">Soirée Streameo</legend>
        <div className="form-grid">
          <SceneSelect label="Scène quand un film commence (le soir)" name="movieScene" scenes={scenes} value={settings.movieScene} />
          <SceneSelect label="Scène quand le film est fini" name="movieEndScene" scenes={scenes} value={settings.movieEndScene} />
        </div>
      </fieldset>
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="lbl">Mode absence (proposé avant chaque voyage)</legend>
        <div className="form-grid">
          <SceneSelect label="Scène au départ" name="awayScene" scenes={scenes} value={settings.awayScene} />
          <SceneSelect label="Scène le jour du retour" name="backScene" scenes={scenes} value={settings.backScene} />
        </div>
        {mailboxes.length > 0 ? (
          <div className="cluster" role="group" aria-label="Boîtes qui répondent pendant un voyage">
            {mailboxes.map((m) => (
              <label key={m.id} className="toggle">
                <input type="checkbox" name="awayMailboxes" value={m.id} defaultChecked={settings.awayMailboxes.includes(m.id)} /> {m.label}
              </label>
            ))}
          </div>
        ) : (
          <p className="tiny soft">Aucune boîte mail branchée : la réponse automatique attendra (Réglages › Mails).</p>
        )}
        <label className="field">
          <span>Texte de la réponse automatique ({"{retour}"} = date du retour)</span>
          <textarea className="input" name="awayMessage" rows={5} maxLength={2000} defaultValue={settings.awayMessage} />
        </label>
      </fieldset>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer les réglages
        </button>
      </div>
    </form>
  );
}

export function StreameoSettings({ baseUrl }: { baseUrl: string | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data) => {
        await run(
          () => api("/api/streameo/reglages", { method: "PATCH", body: { baseUrl: String(data.get("baseUrl") ?? "").trim() || null } }),
          "Adresse enregistrée.",
        );
      })}
    >
      <label className="field">
        <span>Adresse de Streameo (liens « Reprendre »)</span>
        <input
          className="input mono"
          name="baseUrl"
          type="url"
          defaultValue={baseUrl ?? ""}
          placeholder="https://nas.exemple.ts.net:8050"
        />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer l&apos;adresse
        </button>
      </div>
    </form>
  );
}

export function ForgetWatch({ id, title }: { id: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          window.confirm(`Oublier « ${title} » ? Elle sort de la reprise et de l'historique.`) &&
          void run(() => api(`/api/streameo/lectures/${id}`, { method: "DELETE" }))
        }
      >
        Oublier<span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}
