"use client";

import Link from "@/components/link";
import { useState } from "react";
import { CATEGORIES, CATEGORY_IDS } from "@/domains/documents/format";
import type { FilingProposal } from "@/domains/messages/media-filing";
import { Dialog } from "../dialog";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./media.module.css";

/**
 * « Ranger » une pièce d'une conversation dans Documents (V7 MSG9, étape 12B) : titre, catégorie, projet et double éventuel
 * se voient avant ; rien n'est enregistré sans « Ranger au coffre ».
 */
type Proposal = FilingProposal & { projects: { id: string; label: string }[] };

export function MediaFiling({ fileId, about }: { fileId: string; about: string }) {
  const [open, setOpen] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const { busy, error, run } = useAction();
  const path = `/api/messages/medias/${fileId}/rangement`;
  if (done)
    return (
      <Link className="tiny" href={`/documents/${done}`}>
        Rangé dans Documents
      </Link>
    );
  return (
    <>
      <button
        type="button"
        className={`btn small ${styles.ask}`}
        disabled={busy}
        onClick={() =>
          void run(async () => setProposal(await api<Proposal>(path)), "", { refresh: false }).then((ok) => ok && setOpen(true))
        }
      >
        Ranger…<span className="sr"> dans Documents : {about}</span>
      </button>
      {!open && <Feedback error={error} />}
      {open && proposal && (
        <Dialog open onClose={() => setOpen(false)} title="Ranger dans Documents" subtitle={about}>
          {!proposal.accepted ? (
            <p>
              Documents n&apos;accepte que les PDF et les images (JPEG, PNG, WebP, HEIC). Télécharge ce fichier pour le garder ailleurs.
            </p>
          ) : (
            <form
              className="stack"
              onSubmit={submitHandler(async (data) => {
                let id = "";
                const ok = await run(async () => {
                  const r = await api<{ documentId: string }>(path, {
                    body: {
                      title: String(data.get("title") ?? ""),
                      category: String(data.get("category")),
                      contextId: String(data.get("contextId") ?? "") || null,
                      acceptDuplicate: data.get("double") === "on",
                    },
                  });
                  id = r.documentId;
                });
                if (ok) {
                  setOpen(false);
                  setDone(id);
                }
              })}
            >
              {proposal.duplicate && (
                <div role="note" className="stack">
                  <p>
                    <strong>Ce fichier est déjà dans Documents</strong>, à l&apos;identique :{" "}
                    <Link href={`/documents/${proposal.duplicate.id}`}>{proposal.duplicate.title ?? "un document protégé"}</Link>.
                  </p>
                  <label className="snooze-choice">
                    <input type="checkbox" name="double" required />
                    <span>En ranger quand même un second</span>
                  </label>
                </div>
              )}
              <label className="field">
                <span>Titre</span>
                <input className="input" name="title" defaultValue={proposal.title} maxLength={200} required />
              </label>
              <label className="field">
                <span>Catégorie</span>
                <select className="select" name="category" defaultValue="autre">
                  {CATEGORY_IDS.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORIES[c]}
                    </option>
                  ))}
                </select>
              </label>
              <label className="field">
                <span>Projet</span>
                <select
                  className="select"
                  name="contextId"
                  defaultValue={proposal.projects.some((p) => p.id === proposal.contextId) ? proposal.contextId! : ""}
                >
                  <option value="">Aucun</option>
                  {proposal.projects.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </label>
              <p className="tiny soft">Destination : le coffre chiffré de SYLAS. L&apos;original reste dans la conversation.</p>
              <Feedback error={error} />
              <div className="cluster">
                <button type="submit" className="btn primary" disabled={busy}>
                  Ranger au coffre
                </button>
              </div>
            </form>
          )}
        </Dialog>
      )}
    </>
  );
}
