"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Assurance de l'employeur (plan unique 38) : la proposition née d'un contrat
 * de travail, l'annexe à demander puis relier, et l'activation — jamais sur
 * la seule mention de l'employeur.
 */

type Citation = { page: number; excerpt: string };
const base = (id: string) => `/api/documents/${id}/couverture`;

export function CitationList({ documentId, citations, label }: { documentId: string; citations: Citation[]; label: string }) {
  return (
    <ul className="list coverage-sources" aria-label={label}>
      {citations.map((c, i) => (
        <li key={i} className="tiny">
          <Link href={`/documents/${documentId}/couverture/page/${c.page}#extrait`}>p. {c.page}</Link> · « {c.excerpt} »
        </li>
      ))}
    </ul>
  );
}

/** Une annexe citée par le contrat : la demander à l'employeur (une tâche, créée seulement sur demande). */
export function AnnexRequest({ documentId, label, citation }: { documentId: string; label: string; citation: Citation }) {
  const { busy, error, notice, run } = useAction();
  return (
    <li className="stack" style={{ gap: 4 }}>
      <span>
        Le contrat renvoie à <b>« {label} »</b> pour le détail : demande-la à l&apos;employeur, puis dépose-la au coffre et lis-la.
      </span>
      <CitationList documentId={documentId} citations={[citation]} label={`Où le contrat cite ${label}`} />
      <span className="cluster">
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() =>
            void run(() => api(`${base(documentId)}/annexe-tache`, { body: { label } }), "Tâche ajoutée : rien n'a été envoyé.")
          }
        >
          Ajouter la demande à mes tâches<span className="sr"> : {label}</span>
        </button>
        <Feedback error={error} notice={notice} />
      </span>
    </li>
  );
}

/** Ce que SYLAS a relevé au dépôt d'un contrat de travail : une proposition, à accepter ou écarter. */
export function EmploymentHint({
  documentId,
  status,
  mentions,
  annexes,
  duplicateOf,
}: {
  documentId: string;
  status: "proposed" | "accepted" | "dismissed" | "duplicate";
  mentions: Citation[];
  annexes: { label: string; citation: Citation }[];
  duplicateOf: { id: string; title: string } | null;
}) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  if (status === "duplicate") {
    return (
      <p className="alert" data-tone="warning">
        Même fichier qu&apos;un contrat déjà déposé
        {duplicateOf && (
          <>
            {" "}
            : <Link href={`/documents/${duplicateOf.id}`}>« {duplicateOf.title} »</Link>
          </>
        )}
        . Rien n&apos;est proposé une seconde fois.
      </p>
    );
  }
  return (
    <div className="stack">
      <p>
        Ce contrat de travail <b>mentionne une assurance collective</b>. Ce n&apos;est pas encore une garantie : il faut ses conditions.
      </p>
      <CitationList documentId={documentId} citations={mentions} label="Où le contrat parle d'assurance" />
      {annexes.length > 0 && (
        <ul className="list" aria-label="Annexes citées">
          {annexes.map((a) => (
            <AnnexRequest key={a.label} documentId={documentId} label={a.label} citation={a.citation} />
          ))}
        </ul>
      )}
      {status === "dismissed" && <p className="tiny muted">Tu avais écarté cette proposition.</p>}
      <div className="cluster">
        <button
          type="button"
          className="btn primary"
          disabled={busy}
          onClick={async () => {
            if (await run(() => api(`${base(documentId)}/proposition`, { body: {} }))) router.push(`/documents/${documentId}/couverture`);
          }}
        >
          Proposer une couverture à confirmer
        </button>
        {status === "proposed" && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void run(() => api(`${base(documentId)}/proposition`, { method: "DELETE" }), "Proposition écartée.")}
          >
            Ce n&apos;est pas une assurance
          </button>
        )}
      </div>
      <Feedback error={error} />
    </div>
  );
}

/** Relier l'annexe lue (une fiche de couverture du plan 37) qui décrit les garanties. */
export function LinkAnnex({
  documentId,
  candidates,
  current,
}: {
  documentId: string;
  candidates: { documentId: string; title: string }[];
  current: string | null;
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="cluster"
      onSubmit={submitHandler(async (data) => {
        const annexDocumentId = String(data.get("annex") ?? "") || null;
        await run(
          () => api(`${base(documentId)}/annexe`, { method: "PUT", body: { annexDocumentId } }),
          annexDocumentId ? "Annexe reliée." : "Annexe détachée.",
        );
      })}
    >
      <label className="field">
        <span>Annexe qui décrit l&apos;assurance</span>
        <select className="select" name="annex" defaultValue={current ?? ""}>
          <option value="">Aucune</option>
          {candidates.map((c) => (
            <option key={c.documentId} value={c.documentId}>
              {c.title}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Relier l&apos;annexe
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Activer : refusé tant qu'aucune garantie n'est vérifiée ; un changement de contrat demande de confirmer le remplacement. */
export function ActivateCoverage({ documentId, replaces }: { documentId: string; replaces: { documentId: string; title: string }[] }) {
  const { busy, error, notice, run } = useAction();
  const [replace, setReplace] = useState(false);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async () => {
        await run(() => api(`${base(documentId)}/activer`, { body: { replaceOther: replace } }), "Couverture activée.");
      })}
    >
      {replaces.length > 0 && (
        <label className="cluster">
          <input type="checkbox" className="toggle" checked={replace} onChange={(e) => setReplace(e.target.checked)} />
          <span>
            Ce contrat remplace {replaces.map((r) => `« ${r.title} »`).join(", ")} (l&apos;ancienne couverture sera terminée, ses demandes
            restent suivies)
          </span>
        </label>
      )}
      <div>
        <button type="submit" className="btn primary" disabled={busy || (replaces.length > 0 && !replace)}>
          Activer la couverture
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
