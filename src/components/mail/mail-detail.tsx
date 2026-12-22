"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { submitHandler } from "../forms";
import { openReply } from "./composer/composer-host";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Pièces interactives de la fiche d'un mail (/mails/[id]) : corps affiché
 * sans risque, actions (traité, ranger, trier à nouveau), correction du tri,
 * réponse (dans la fenêtre de rédaction ; brouillon proposé par l'IA à la demande, envoi validé par Alex).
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

export type DraftView = {
  status: "draft" | "queued" | "sent" | "failed" | "discarded";
  aiGenerated: boolean;
  lastError: string | null;
} | null;

/**
 * Répondre à un mail (Communication V7, 07B) : Répondre, Répondre à tous et Transférer ouvrent la fenêtre de
 * rédaction (mise en forme, citation protégée, contrôles avant envoi, « Suivre la réponse »). Claude peut proposer
 * un brouillon (avec une consigne) : il s'ouvre dans la même fenêtre, à relire avant d'envoyer.
 */
export function ReplyPanel({ id, draft, replyAll }: { id: string; draft: DraftView; replyAll: boolean }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const [instruction, setInstruction] = useState("");
  const current = draft && draft.status !== "discarded" && draft.status !== "sent" ? draft : null;
  // Une réponse envoyée depuis la fenêtre : la page montre aussitôt « en cours d'envoi ».
  useEffect(() => {
    const refresh = () => router.refresh();
    window.addEventListener("sylas:compose-sent", refresh);
    return () => window.removeEventListener("sylas:compose-sent", refresh);
  }, [router]);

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
      <div className="cluster">
        <button type="button" className="btn primary" onClick={() => openReply(id, "reply")}>
          {current ? "Reprendre la réponse" : "Répondre"}
        </button>
        {replyAll && !current && (
          <button type="button" className="btn" onClick={() => openReply(id, "reply_all")}>
            Répondre à tous
          </button>
        )}
        <button type="button" className="btn" onClick={() => openReply(id, "forward")}>
          Transférer
        </button>
      </div>
      {current && (
        <p className="tiny muted">Un brouillon de réponse est enregistré{current.aiGenerated ? " (proposé par l'IA, à relire)" : ""}.</p>
      )}
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        onSubmit={submitHandler(async () => {
          const ok = await run(
            () => api(`/api/mails/${id}/draft`, { body: { instruction: instruction || null } }),
            "Brouillon proposé : relis-le avant d'envoyer.",
          );
          // Le texte proposé s'ouvre dans la fenêtre de rédaction (rechargée si elle était ouverte).
          if (ok) openReply(id, "reply", { reload: true });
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
