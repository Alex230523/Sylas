"use client";

import { Ago } from "../ago";
import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Proches : inviter (le lien n'est montré qu'une fois), choisir les espaces
 * ouverts, annuler une invitation, retirer un accès.
 */
type Grant = { space: string; level: "read" | "write" };
export type MemberRow = {
  id: string;
  name: string;
  email: string;
  createdAt: string;
  spaces: Grant[];
  securityComplete: boolean;
  lastSignInAt: string | null;
};
export type InvitationRow = { id: string; name: string; spaces: Grant[]; createdAt: string; expiresAt: string; status: string };
export type SpaceOption = { id: string; label: string; hint: string; levels: string[] };

const DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", timeZone: "Europe/Brussels" });

/** Lit les cases « espace » du formulaire : aucun, lecture ou lecture et écriture. */
function grantsOf(data: FormData, spaces: SpaceOption[]): Grant[] {
  return spaces.flatMap((s) => {
    const value = String(data.get(`space-${s.id}`) ?? "none");
    return value === "read" || value === "write" ? [{ space: s.id, level: value }] : [];
  });
}

function SpaceChoices({ spaces, current, idPrefix }: { spaces: SpaceOption[]; current: Grant[]; idPrefix: string }) {
  return (
    <div className="g" role="group" aria-label="Espaces ouverts">
      {spaces.map((s) => {
        const level = current.find((g) => g.space === s.id)?.level ?? "none";
        return (
          <label key={s.id} className="field s4" htmlFor={`${idPrefix}-${s.id}`}>
            <span>
              {s.label} <span className="tiny soft">· {s.hint}</span>
            </span>
            <select className="select" id={`${idPrefix}-${s.id}`} name={`space-${s.id}`} defaultValue={level}>
              <option value="none">Fermé</option>
              <option value="read">Lecture</option>
              {s.levels.includes("write") && <option value="write">Lecture et écriture</option>}
            </select>
          </label>
        );
      })}
    </div>
  );
}

export function MembersSettings({
  members,
  invitations,
  spaces,
  full,
}: {
  members: MemberRow[];
  invitations: InvitationRow[];
  spaces: SpaceOption[];
  full: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const [link, setLink] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <div className="stack">
      <Feedback error={error} notice={notice} />
      {link && (
        <div className="alert" role="status">
          <p style={{ marginBottom: 8 }}>
            Invitation créée. Envoie ce lien à ton proche (valable sept jours, une seule fois) : il ne sera{" "}
            <strong>plus jamais affiché</strong>.
          </p>
          <code className="mono token">{link}</code>
          <div className="cluster" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn small"
              onClick={async () => {
                await navigator.clipboard.writeText(link);
                setCopied(true);
              }}
            >
              {copied ? "Copié" : "Copier le lien"}
            </button>
            <button type="button" className="btn small" onClick={() => setLink(null)}>
              J&apos;ai envoyé le lien
            </button>
          </div>
        </div>
      )}

      {members.length > 0 && (
        <ul className="list" aria-label="Proches">
          {members.map((m) => (
            <li key={m.id} className="stack" style={{ gap: 8 }}>
              <div className="row" style={{ alignItems: "center" }}>
                <span>
                  <strong>{m.name}</strong> <span className="tiny mono muted">{m.email}</span>
                  <span className="tiny mono muted">
                    {" "}
                    · connecté <Ago date={m.lastSignInAt} />
                  </span>
                  {!m.securityComplete && <span className="tiny mono"> · sécurité à terminer</span>}
                </span>
                <button
                  type="button"
                  className="btn small danger"
                  disabled={busy}
                  onClick={() => {
                    if (!window.confirm(`Retirer l'accès de ${m.name} ? Son compte sera supprimé.`)) return;
                    void run(() => api(`/api/proches/${encodeURIComponent(m.id)}`, { method: "DELETE" }), "Accès retiré.");
                  }}
                >
                  Retirer l&apos;accès<span className="sr"> de {m.name}</span>
                </button>
              </div>
              <form
                className="stack"
                style={{ gap: 8 }}
                onSubmit={submitHandler((data) =>
                  run(
                    () =>
                      api(`/api/proches/${encodeURIComponent(m.id)}/espaces`, { method: "PUT", body: { spaces: grantsOf(data, spaces) } }),
                    "Espaces enregistrés.",
                  ),
                )}
              >
                <SpaceChoices spaces={spaces} current={m.spaces} idPrefix={`m-${m.id}`} />
                <div>
                  <button type="submit" className="btn small" disabled={busy}>
                    Enregistrer les espaces<span className="sr"> de {m.name}</span>
                  </button>
                </div>
              </form>
            </li>
          ))}
        </ul>
      )}

      {invitations.length > 0 && (
        <ul className="list" aria-label="Invitations en attente">
          {invitations.map((i) => (
            <li key={i.id} className="row" style={{ alignItems: "center" }}>
              <span>
                Invitation pour <strong>{i.name}</strong>
                <span className="tiny mono muted">
                  {" "}
                  · {i.status === "pending" ? `valable jusqu'au ${DAY.format(new Date(i.expiresAt))}` : "expirée"}
                </span>
              </span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => void run(() => api(`/api/proches/invitations/${i.id}`, { method: "DELETE" }), "Invitation annulée.")}
              >
                Annuler<span className="sr"> l&apos;invitation pour {i.name}</span>
              </button>
            </li>
          ))}
        </ul>
      )}

      {full ? (
        <p className="soft">Cinq proches au plus, invitations en cours comprises.</p>
      ) : (
        <form
          className="stack"
          aria-label="Inviter un proche"
          onSubmit={submitHandler(async (data, form) => {
            let url = "";
            const ok = await run(async () => {
              url = (
                await api<{ url: string }>("/api/proches/invitations", {
                  body: { name: String(data.get("name") ?? ""), spaces: grantsOf(data, spaces) },
                })
              ).url;
            });
            if (ok) {
              setCopied(false);
              setLink(url);
              form.reset();
            }
          })}
        >
          <label className="field">
            <span>Prénom du proche</span>
            <input className="input" name="name" required maxLength={80} placeholder="Camille" />
          </label>
          <SpaceChoices spaces={spaces} current={[]} idPrefix="invite" />
          <div>
            <button type="submit" className="btn primary" disabled={busy}>
              Créer le lien d&apos;invitation
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
