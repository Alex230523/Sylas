"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { sendOff } from "../effects";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Pièces interactives de la fiche d'un mail (/mails/[id]) : corps affiché
 * sans risque, actions (traité, ranger, trier à nouveau), correction du tri,
 * réponse (brouillon de l'IA ou d'Alex, envoi validé par Alex).
 */

const noSubscription = () => () => undefined;

/** Corps HTML dans une iframe sandbox (aucun script, aucune origine), images distantes à la demande. */
export function MailBody({
  id,
  hasHtml,
  text,
  onLoaded,
}: {
  id: string;
  hasHtml: boolean;
  text: string | null;
  /** Le contenu est affiché (texte rendu, ou cadre HTML chargé) : le lecteur peut alors le compter comme lu (V7 M7). */
  onLoaded?: () => void;
}) {
  const [images, setImages] = useState(false);
  // Le cadre est créé après l'hydratation quand on attend son chargement : rendu par le serveur, il pourrait
  // finir de charger avant que React n'écoute, et le mail ne serait jamais compté comme lu.
  const hydrated = useSyncExternalStore(
    noSubscription,
    () => true,
    () => false,
  );
  const mounted = hydrated || !onLoaded;
  useEffect(() => {
    if (!hasHtml) onLoaded?.();
  }, [hasHtml, onLoaded]);
  if (!hasHtml) {
    return <div className="mail-text">{text?.trim() || "(mail vide)"}</div>;
  }
  return (
    <div className="stack" style={{ gap: 8 }}>
      {mounted ? (
        <iframe
          className="mail-frame"
          title="Contenu du mail"
          sandbox=""
          referrerPolicy="no-referrer"
          src={`/api/mails/${id}/html${images ? "?images=1" : ""}`}
          onLoad={() => onLoaded?.()}
        />
      ) : (
        <div className="mail-frame" aria-hidden="true" />
      )}
      {!images && (
        <p className="tiny muted">
          Images distantes bloquées (elles servent souvent à savoir que tu as ouvert le mail).{" "}
          <button type="button" className="btn small" onClick={() => setImages(true)}>
            Afficher les images
          </button>
        </p>
      )}
    </div>
  );
}

export function MailActions({
  id,
  handled,
  inInbox,
  canRetriage,
}: {
  id: string;
  handled: boolean;
  inInbox: boolean;
  canRetriage: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="cluster">
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() =>
            void run(
              () => api(`/api/mails/${id}`, { method: "PATCH", body: { handled: !handled } }),
              handled ? "Remis dans « À traiter »." : "Marqué traité.",
            )
          }
        >
          {handled ? "Remettre à traiter" : "Marquer traité"}
        </button>
        {inInbox && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              void run(() => api(`/api/mails/${id}/archive`, { body: {} }), "Rangé dans les archives du fournisseur d'ici une minute.")
            }
          >
            Ranger chez le fournisseur
          </button>
        )}
        {canRetriage && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api(`/api/mails/${id}/triage/relance`, { body: {} }), "Remis dans la file du tri.")}
          >
            Trier avec l&apos;IA
          </button>
        )}
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

const TYPES = [
  ["action", "À faire"],
  ["info", "Info"],
  ["facture", "Facture"],
  ["billet", "Billet"],
  ["commande", "Commande"],
  ["newsletter", "Newsletter"],
] as const;

/** Correction du tri par Alex : définitive, et elle nourrit le jeu de test du tri. */
export function TriageEditor({
  id,
  type,
  urgency,
  contextId,
  dueOn,
  contexts,
}: {
  id: string;
  type: string | null;
  urgency: number | null;
  contextId: string | null;
  dueOn: string | null;
  contexts: { id: string; label: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data) => {
        const due = String(data.get("dueOn") ?? "");
        const context = String(data.get("contextId") ?? "");
        await run(
          () =>
            api(`/api/mails/${id}/triage`, {
              body: {
                type: String(data.get("type")),
                urgency: Number(data.get("urgency")),
                contextId: context || null,
                dueOn: due || null,
              },
            }),
          "Tri corrigé.",
        );
      })}
    >
      <label className="field">
        <span>Type</span>
        <select className="select" name="type" defaultValue={type ?? "info"}>
          {TYPES.map(([value, label]) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Urgence</span>
        <select className="select" name="urgency" defaultValue={String(urgency ?? 2)}>
          <option value="1">Basse</option>
          <option value="2">Normale</option>
          <option value="3">Haute</option>
          <option value="4">Critique</option>
        </select>
      </label>
      <label className="field">
        <span>Contexte</span>
        <select className="select" name="contextId" defaultValue={contextId ?? ""}>
          <option value="">Aucun</option>
          {contexts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Échéance</span>
        <input className="input" type="date" name="dueOn" defaultValue={dueOn ?? ""} />
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn" disabled={busy}>
          Corriger le tri
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

type Address = { name: string | null; address: string };
export type DraftView = {
  status: "draft" | "queued" | "sent" | "failed" | "discarded";
  to: Address[];
  cc: Address[];
  subject: string;
  body: string;
  aiGenerated: boolean;
  followUp: boolean;
  lastError: string | null;
} | null;

function formatList(list: Address[]): string {
  return list.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(", ");
}

/** « Nom <adresse>, adresse » → adresses ; une adresse invalide est refusée par le serveur. */
function parseList(text: string): Address[] {
  return text
    .split(/[,;\n]/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const m = /^(.*)<([^>]+)>$/.exec(part);
      return m ? { name: m[1]!.trim().replace(/^"|"$/g, "") || null, address: m[2]!.trim() } : { name: null, address: part };
    });
}

/**
 * Réponse à un mail : Claude peut proposer un brouillon (avec une consigne),
 * Alex le relit, le corrige et clique « Envoyer ». « Suivre la réponse » crée
 * une tâche en attente et prépare une relance après 5 jours sans réponse.
 */
export function ReplyComposer({ id, draft, defaults }: { id: string; draft: DraftView; defaults: { to: Address[]; subject: string } }) {
  const { busy, error, notice, run } = useAction();
  const [instruction, setInstruction] = useState("");
  const current = draft && draft.status !== "discarded" && draft.status !== "sent" ? draft : null;

  if (draft?.status === "queued") {
    return <p className="alert">Réponse en cours d&apos;envoi : le worker l&apos;envoie dans les secondes qui viennent.</p>;
  }
  return (
    <div className="stack">
      {draft?.status === "failed" && (
        <div className="alert" data-tone="critical">
          <p>La réponse n&apos;est pas partie{draft.lastError ? ` : ${draft.lastError}` : "."}</p>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api(`/api/mails/${id}/send`, { body: { retry: true } }), "Nouvel essai demandé.")}
          >
            Réessayer l&apos;envoi
          </button>
        </div>
      )}
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        onSubmit={submitHandler(async () => {
          await run(
            () => api(`/api/mails/${id}/draft`, { body: { instruction: instruction || null } }),
            "Brouillon proposé : relis-le avant d'envoyer.",
          );
        })}
      >
        <label className="field" style={{ flex: "1 1 260px" }}>
          <span>Consigne pour l&apos;IA (facultatif)</span>
          <input
            className="input"
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            maxLength={500}
            placeholder="Accepte, propose samedi 10 h"
          />
        </label>
        <button type="submit" className="btn" disabled={busy}>
          {current?.aiGenerated ? "Proposer un autre brouillon" : "Proposer une réponse"}
        </button>
      </form>
      <form
        key={`${current?.subject ?? ""}|${current?.body ?? ""}`}
        className="stack"
        onSubmit={submitHandler(async (data, form) => {
          // Relevée avant l'envoi : le formulaire laisse place à « Réponse en cours d'envoi ».
          const place = form.querySelector('button[value="send"]')?.getBoundingClientRect() ?? null;
          const body = {
            to: parseList(String(data.get("to") ?? "")),
            cc: parseList(String(data.get("cc") ?? "")),
            subject: String(data.get("subject") ?? ""),
            body: String(data.get("body") ?? ""),
            followUp: data.get("followUp") === "on",
          };
          if (data.get("intent") === "save")
            await run(() => api(`/api/mails/${id}/draft`, { method: "PUT", body }), "Brouillon enregistré.");
          else if (await run(() => api(`/api/mails/${id}/send`, { body }), "Réponse envoyée à la boîte d'envoi.")) sendOff(place);
        })}
      >
        <label className="field">
          <span>À</span>
          <input className="input" name="to" required defaultValue={formatList(current?.to ?? defaults.to)} />
        </label>
        <label className="field">
          <span>Copie</span>
          <input className="input" name="cc" defaultValue={formatList(current?.cc ?? [])} />
        </label>
        <label className="field">
          <span>Objet</span>
          <input className="input" name="subject" required maxLength={500} defaultValue={current?.subject ?? defaults.subject} />
        </label>
        <label className="field">
          <span>Message{current?.aiGenerated ? " (proposé par l'IA, à relire)" : ""}</span>
          <textarea className="input textarea" name="body" required rows={10} defaultValue={current?.body ?? ""} />
        </label>
        <label className="toggle">
          <input type="checkbox" name="followUp" defaultChecked={current?.followUp ?? false} />
          <span>Suivre la réponse (tâche en attente, relance proposée après 5 jours)</span>
        </label>
        <div className="cluster">
          <button type="submit" className="btn primary" name="intent" value="send" disabled={busy}>
            Envoyer
          </button>
          <button type="submit" className="btn" name="intent" value="save" disabled={busy}>
            Enregistrer le brouillon
          </button>
          {current && (
            <button
              type="button"
              className="btn danger"
              disabled={busy}
              onClick={() => void run(() => api(`/api/mails/${id}/draft`, { method: "DELETE" }), "Brouillon supprimé.")}
            >
              Supprimer le brouillon
            </button>
          )}
        </div>
      </form>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** État d'un colis corrigé par Alex (livré, retourné…). */
export function ParcelStatus({ id, status }: { id: string; status: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <label className="sr" htmlFor={`colis-${id}`}>
        État du colis
      </label>
      <select
        id={`colis-${id}`}
        className="select"
        style={{ width: "auto", minHeight: 36 }}
        defaultValue={status}
        disabled={busy}
        onChange={(e) => void run(() => api(`/api/parcels/${id}`, { method: "PATCH", body: { status: e.target.value } }))}
      >
        <option value="ordered">Commandé</option>
        <option value="shipped">Expédié</option>
        <option value="delivered">Livré</option>
        <option value="returned">Retourné</option>
        <option value="cancelled">Annulé</option>
      </select>
      {error && (
        <span role="alert" className="tiny">
          {error}
        </span>
      )}
    </span>
  );
}
