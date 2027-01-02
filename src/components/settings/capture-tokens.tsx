"use client";

import { useState } from "react";
import { Ago } from "../ago";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Jetons de capture pour les Raccourcis iOS : création (le jeton n'est
 * montré qu'une fois), liste, révocation.
 */
export type TokenRow = {
  id: string;
  label: string;
  scope:
    | "capture"
    | "assistant"
    | "documents"
    | "sante"
    | "sport"
    | "notes"
    | "streameo"
    | "homestead"
    | "messages"
    | "voyages"
    | "consommables"
    | "trajets";
  hint: string;
  createdAt: string;
  lastUsedAt: string | null;
  revoked: boolean;
};

const SCOPE_LABELS: Record<TokenRow["scope"], string> = {
  capture: "capture",
  assistant: "assistant (Dis Siri, SYLAS)",
  documents: "documents (Range ce ticket)",
  sante: "Apple Santé (Health Auto Export)",
  sport: "arrivée à la salle",
  notes: "mémo vocal (notes)",
  streameo: "Streameo (lectures)",
  messages: "Messages (dépôt uniquement)",
  homestead: "Homestead (partage et dictée)",
  voyages: "Voyages (dossier Pin Traveler du Mac)",
  consommables: "Consommables (bouton « j'en entame un »)",
  trajets: "Trajets (« je pars », « j'arrive »)",
};

export function CaptureTokens({
  tokens,
  endpoint,
  siriEndpoint,
  documentsEndpoint,
  healthEndpoint,
  arrivalEndpoint,
  memoEndpoint,
  streameoEndpoint,
  homesteadEndpoint,
}: {
  tokens: TokenRow[];
  endpoint: string;
  siriEndpoint: string;
  documentsEndpoint: string;
  healthEndpoint: string;
  arrivalEndpoint: string;
  memoEndpoint: string;
  streameoEndpoint: string;
  homesteadEndpoint: string;
}) {
  const { busy, error, run } = useAction();
  const [created, setCreated] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  return (
    <div className="stack">
      <Feedback error={error} />
      {created && (
        <div className="alert" role="status">
          <p style={{ marginBottom: 8 }}>
            Jeton créé. Copie-le maintenant dans ton Raccourci : il ne sera <strong>plus jamais affiché</strong>.
          </p>
          <code className="mono token">{created}</code>
          <div className="cluster" style={{ marginTop: 8 }}>
            <button
              type="button"
              className="btn small"
              onClick={async () => {
                await navigator.clipboard.writeText(created);
                setCopied(true);
              }}
            >
              {copied ? "Copié" : "Copier"}
            </button>
            <button type="button" className="btn small" onClick={() => setCreated(null)}>
              J&apos;ai copié le jeton
            </button>
          </div>
        </div>
      )}
      {tokens.length > 0 && (
        <ul className="list" style={{ gap: 8 }}>
          {tokens.map((t) => (
            <li key={t.id} className="row" style={{ alignItems: "center" }}>
              <span className={t.revoked ? "muted" : undefined}>
                {t.label} <span className="mono tiny muted">…{t.hint}</span>
                <span className="tiny mono muted"> · {SCOPE_LABELS[t.scope]}</span>
                <span className="tiny mono muted">
                  {" "}
                  · utilisé <Ago date={t.lastUsedAt} />
                </span>
                {t.revoked && <span className="tiny mono"> · révoqué</span>}
              </span>
              {!t.revoked && (
                <button
                  type="button"
                  className="btn small danger"
                  disabled={busy}
                  onClick={() => void run(() => api(`/api/capture-tokens/${t.id}`, { method: "DELETE" }))}
                >
                  Révoquer<span className="sr"> le jeton {t.label}</span>
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        onSubmit={submitHandler(async (data, form) => {
          let token = "";
          const ok = await run(async () => {
            token = (
              await api<{ token: string }>("/api/capture-tokens", {
                body: { label: String(data.get("label") ?? ""), scope: String(data.get("scope") ?? "capture") },
              })
            ).token;
          });
          if (ok) {
            setCopied(false);
            setCreated(token);
            form.reset();
          }
        })}
      >
        <label className="field">
          <span>Nom de l&apos;appareil</span>
          <input className="input" name="label" required maxLength={60} placeholder="iPhone d'Alex" />
        </label>
        <label className="field">
          <span>Portée</span>
          <select className="select" name="scope" defaultValue="capture">
            <option value="capture">Capture (ajouter une tâche à trier)</option>
            <option value="assistant">Assistant (Dis Siri, SYLAS)</option>
            <option value="documents">Documents (Range ce ticket)</option>
            <option value="sante">Apple Santé (séances et mesures)</option>
            <option value="messages">Messages (passerelle Mac)</option>
            <option value="sport">Sport (arrivée à la salle)</option>
            <option value="notes">Notes (mémo vocal après une réunion)</option>
            <option value="streameo">Streameo (lectures envoyées par Streameo)</option>
            <option value="homestead">Homestead (partage et dictée des trouvailles)</option>
            <option value="voyages">Voyages (dossier Pin Traveler du Mac, dépôt uniquement)</option>
            <option value="consommables">Consommables (bouton physique : retire 1, rien d&apos;autre)</option>
            <option value="trajets">Trajets (l&apos;iPhone signale un départ ou une arrivée, rien d&apos;autre)</option>
          </select>
        </label>
        <button type="submit" className="btn primary" disabled={busy}>
          Créer un jeton
        </button>
      </form>
      <p className="tiny muted">
        Capture : <code className="mono">{endpoint}</code> · Assistant : <code className="mono">{siriEndpoint}</code> · Documents :{" "}
        <code className="mono">{documentsEndpoint}</code> · Apple Santé : <code className="mono">{healthEndpoint}</code> · Arrivée à la
        salle : <code className="mono">{arrivalEndpoint}</code> · Mémo vocal : <code className="mono">{memoEndpoint}</code> · Streameo :{" "}
        <code className="mono">{streameoEndpoint}</code> · Homestead : <code className="mono">{homesteadEndpoint}</code>
      </p>
    </div>
  );
}
