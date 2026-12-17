"use client";

import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Agenda : brancher Apple Calendar et Parasport Manager, régler
 * chaque calendrier, relancer un envoi en échec.
 */
type Option = { id: string; label: string };

export function ICloudConnectForm({ connected }: { connected: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api<{ calendars: number }>("/api/calendar/connect/icloud", {
              body: { username: String(data.get("username") ?? ""), password: String(data.get("password") ?? "") },
            }),
          "Apple Calendar est connecté ; la première synchronisation démarre dans la minute.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Identifiant Apple</span>
          <input className="input" name="username" type="email" autoComplete="username" required maxLength={200} />
        </label>
        <label className="field">
          <span>Mot de passe d&apos;application</span>
          <input
            className="input"
            name="password"
            type="password"
            autoComplete="off"
            required
            maxLength={200}
            placeholder="xxxx-xxxx-xxxx-xxxx"
            aria-describedby="icloud-help"
          />
        </label>
      </div>
      <p id="icloud-help" className="tiny muted">
        À créer sur appleid.apple.com → Connexion et sécurité → Mots de passe d&apos;application (double authentification requise). Ce
        n&apos;est PAS ton mot de passe Apple. SYLAS l&apos;essaie avant de le garder, chiffré.
      </p>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {connected ? "Remplacer les identifiants" : "Connecter Apple Calendar"}
        </button>
      </div>
    </form>
  );
}

export function PcmConnectForm({ connected, contexts }: { connected: boolean; contexts: Option[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api<{ events: number }>("/api/calendar/connect/pcm", {
              body: { feedUrl: String(data.get("feedUrl") ?? ""), contextId: String(data.get("contextId") ?? "") || null },
            }),
          "Abonnement enregistré ; les matchs arrivent dans l'agenda dans la minute.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Lien d&apos;abonnement (.ics)</span>
          <input className="input" name="feedUrl" type="url" required maxLength={2000} placeholder="https://…/api/calendar/feed/…" />
        </label>
        <label className="field">
          <span>Contexte</span>
          <select className="select" name="contextId" defaultValue="tigerstorm">
            <option value="">Aucun</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <p className="tiny muted">
        Dans Parasport Manager : Calendrier → lien d&apos;abonnement personnel. Le lien contient un jeton : SYLAS le garde chiffré.
      </p>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          {connected ? "Remplacer le lien" : "S'abonner"}
        </button>
      </div>
    </form>
  );
}

export type CalendarRowData = {
  id: string;
  displayName: string;
  connectorLabel: string;
  contextId: string | null;
  syncEnabled: boolean;
  writable: boolean;
  isDefault: boolean;
  eventCount: number;
  color: string | null;
};

export function CalendarsTable({ calendars, contexts }: { calendars: CalendarRowData[]; contexts: Option[] }) {
  const { busy, error, run } = useAction();
  const patch = (id: string, body: Record<string, unknown>) => run(() => api(`/api/calendars/${id}`, { method: "PATCH", body }));
  return (
    <div className="stack">
      <Feedback error={error} />
      <div className="table-wrap">
        <table className="table">
          <caption className="sr">Calendriers</caption>
          <thead>
            <tr>
              <th scope="col">Calendrier</th>
              <th scope="col">Contexte</th>
              <th scope="col">Synchronisé</th>
              <th scope="col">Par défaut</th>
              <th scope="col" className="num">
                Événements
              </th>
            </tr>
          </thead>
          <tbody>
            {calendars.map((c) => (
              <tr key={c.id} className={c.syncEnabled ? undefined : "muted"}>
                <td>
                  {c.displayName}
                  <span className="tiny mono muted">
                    {" "}
                    · {c.connectorLabel}
                    {!c.writable && " · lecture seule"}
                  </span>
                </td>
                <td>
                  <label className="sr" htmlFor={`ctx-${c.id}`}>
                    Contexte de {c.displayName}
                  </label>
                  <select
                    id={`ctx-${c.id}`}
                    className="select"
                    defaultValue={c.contextId ?? ""}
                    disabled={busy}
                    onChange={(e) => void patch(c.id, { contextId: e.target.value || null })}
                  >
                    <option value="">Aucun</option>
                    {contexts.map((o) => (
                      <option key={o.id} value={o.id}>
                        {o.label}
                      </option>
                    ))}
                  </select>
                </td>
                <td>
                  <button
                    type="button"
                    className="btn small"
                    aria-pressed={c.syncEnabled}
                    disabled={busy}
                    onClick={() => void patch(c.id, { syncEnabled: !c.syncEnabled })}
                  >
                    {c.syncEnabled ? "Oui" : "Non"}
                    <span className="sr"> : synchronisation de {c.displayName}</span>
                  </button>
                </td>
                <td>
                  {c.isDefault ? (
                    <span className="mono tiny acc">Par défaut</span>
                  ) : (
                    c.writable &&
                    c.syncEnabled && (
                      <button type="button" className="btn small" disabled={busy} onClick={() => void patch(c.id, { isDefault: true })}>
                        Choisir<span className="sr"> {c.displayName} comme calendrier par défaut</span>
                      </button>
                    )
                  )}
                </td>
                <td className="num mono">{c.eventCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function OutboxRetry({ id, title }: { id: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/calendar/outbox/${id}/retry`, { body: {} }))}
      >
        Réessayer<span className="sr"> l&apos;envoi de « {title} »</span>
      </button>
      <Feedback error={error} />
    </>
  );
}
