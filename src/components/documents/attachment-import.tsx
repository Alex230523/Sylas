"use client";

import Link from "@/components/link";
import { useState } from "react";
import { CATEGORIES, CATEGORY_IDS, titleFromFileName, VAULT_ONLY, type Category } from "@/domains/documents/format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Ranger » une pièce jointe de mail dans Documents : titre et catégorie,
 * puis le connecteur du compte télécharge le fichier dans la minute. Un
 * papier d'identité ou un document de santé va toujours au coffre chiffré.
 */
export type AttachmentState = { status: "pending" | "ready" | "sent" | "done" | "failed"; documentId: string | null } | null;

const STATUS: Record<NonNullable<AttachmentState>["status"], string> = {
  pending: "téléchargement en cours…",
  ready: "rangement en cours…",
  sent: "Paperless le traite…",
  done: "rangé",
  failed: "échec (voir Documents)",
};

export function AttachmentImport({
  mailItemId,
  attachmentId,
  filename,
  state,
  paperlessConnected,
}: {
  mailItemId: string;
  attachmentId: string;
  filename: string;
  state: AttachmentState;
  paperlessConnected: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const [open, setOpen] = useState(false);
  const [category, setCategory] = useState<Category>("facture");

  if (state && state.status !== "failed") {
    return (
      <span className="tiny mono muted">
        {state.status === "done" && state.documentId ? (
          <Link href={`/documents/${state.documentId}`}>rangé dans Documents</Link>
        ) : (
          STATUS[state.status]
        )}
      </span>
    );
  }
  if (!open) {
    return (
      <button type="button" className="btn small" onClick={() => setOpen(true)}>
        Ranger<span className="sr"> {filename} dans Documents</span>
      </button>
    );
  }
  const vault = VAULT_ONLY.includes(category) || !paperlessConnected;
  return (
    <form
      className="cluster"
      style={{ alignItems: "flex-end", marginTop: 6 }}
      onSubmit={submitHandler(async (data) => {
        const ok = await run(
          () =>
            api("/api/documents/imports", {
              body: { mailItemId, attachmentId, category, title: String(data.get("title") ?? "") || null },
            }),
          vault ? "Demandé : le fichier va au coffre chiffré dans la minute." : "Demandé : le fichier part dans Paperless dans la minute.",
        );
        if (ok) setOpen(false);
      })}
    >
      <label className="field">
        <span>Titre</span>
        <input className="input" name="title" defaultValue={titleFromFileName(filename)} maxLength={200} required />
      </label>
      <label className="field">
        <span>Catégorie</span>
        <select className="select" value={category} onChange={(e) => setCategory(e.target.value as Category)}>
          {CATEGORY_IDS.map((c) => (
            <option key={c} value={c}>
              {CATEGORIES[c]}
            </option>
          ))}
        </select>
      </label>
      <span className="tiny muted">{vault ? "→ coffre chiffré" : "→ Paperless"}</span>
      <button type="submit" className="btn small primary" disabled={busy}>
        Ranger
      </button>
      <button type="button" className="btn small" onClick={() => setOpen(false)}>
        Annuler
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
