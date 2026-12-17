"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Contacts : brancher les contacts iCloud (en reprenant, si on
 * veut, l'identifiant et le mot de passe d'application de l'agenda), régler
 * chaque carnet, relancer un envoi en échec.
 */
export function ContactsConnectForm({ connected, calendarConnected }: { connected: boolean; calendarConnected: boolean }) {
  const { busy, error, notice, run } = useAction();
  const [reuse, setReuse] = useState(calendarConnected);
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = reuse
          ? { useCalendarAccount: true }
          : { useCalendarAccount: false, username: String(data.get("username") ?? ""), password: String(data.get("password") ?? "") };
        const ok = await run(
          () => api<{ addressBooks: number }>("/api/contacts/connect", { body }),
          "Contacts iCloud branchés ; la première synchronisation démarre dans la minute.",
        );
        if (ok) form.reset();
      })}
    >
      {calendarConnected && (
        <label className="toggle">
          <input type="checkbox" checked={reuse} onChange={(e) => setReuse(e.target.checked)} /> Utiliser l&apos;identifiant Apple et le mot
          de passe d&apos;application de l&apos;agenda
        </label>
      )}
      {!reuse && (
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
              aria-describedby="contacts-help"
            />
          </label>
        </div>
      )}
      <p id="contacts-help" className="tiny muted">
        Mot de passe d&apos;application : appleid.apple.com → Connexion et sécurité → Mots de passe d&apos;application. Ce n&apos;est PAS
        ton mot de passe Apple. SYLAS l&apos;essaie avant de le garder, chiffré.
      </p>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {connected ? "Remplacer les identifiants" : "Brancher les contacts iCloud"}
        </button>
      </div>
    </form>
  );
}

export type AddressBookRow = {
  id: string;
  displayName: string;
  syncEnabled: boolean;
  writable: boolean;
  isDefault: boolean;
  personCount: number;
};

export function AddressBooksTable({ books }: { books: AddressBookRow[] }) {
  const { busy, error, run } = useAction();
  const patch = (id: string, body: Record<string, unknown>) => run(() => api(`/api/address-books/${id}`, { method: "PATCH", body }));
  return (
    <div className="stack">
      <Feedback error={error} />
      <div className="table-wrap">
        <table className="table">
          <caption className="sr">Carnets d&apos;adresses</caption>
          <thead>
            <tr>
              <th scope="col">Carnet</th>
              <th scope="col">Synchronisé</th>
              <th scope="col">Nouvelles fiches</th>
              <th scope="col" className="num">
                Personnes
              </th>
            </tr>
          </thead>
          <tbody>
            {books.map((b) => (
              <tr key={b.id} className={b.syncEnabled ? undefined : "muted"}>
                <td>
                  {b.displayName}
                  {!b.writable && <span className="tiny mono muted"> · lecture seule</span>}
                </td>
                <td>
                  <button
                    type="button"
                    className="btn small"
                    aria-pressed={b.syncEnabled}
                    disabled={busy}
                    onClick={() => void patch(b.id, { syncEnabled: !b.syncEnabled })}
                  >
                    {b.syncEnabled ? "Oui" : "Non"}
                    <span className="sr"> : synchronisation de {b.displayName}</span>
                  </button>
                </td>
                <td>
                  {b.isDefault ? (
                    <span className="mono tiny acc">Par défaut</span>
                  ) : (
                    b.writable &&
                    b.syncEnabled && (
                      <button type="button" className="btn small" disabled={busy} onClick={() => void patch(b.id, { isDefault: true })}>
                        Choisir<span className="sr"> {b.displayName} pour les nouvelles fiches</span>
                      </button>
                    )
                  )}
                </td>
                <td className="num mono">{b.personCount}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function ContactOutboxRetry({ id, name }: { id: string; name: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/contacts/outbox/${id}/retry`, { body: {} }))}
      >
        Réessayer<span className="sr"> l&apos;envoi de « {name} »</span>
      </button>
      <Feedback error={error} />
    </>
  );
}
