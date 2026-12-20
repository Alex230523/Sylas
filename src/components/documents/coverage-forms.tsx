"use client";

import { useRouter } from "next/navigation";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Gestes d'une fiche de couverture (plan unique 37). Tout passe par les
 * actions `documents.coverage.*` (connexion récente) ; l'écran relit la
 * fiche après chaque geste.
 */

const base = (id: string) => `/api/documents/${id}/couverture`;

/** Sans fiche : lire le contrat sur place, ou le remplir à la main. */
export function CoverageStart({ documentId, canRead, refusal }: { documentId: string; canRead: boolean; refusal: string | null }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <div className="stack">
      {canRead ? (
        <p className="tiny soft">
          SYLAS lit le texte du PDF sur cette machine, sans IA et sans rien envoyer. Chaque valeur proposée renvoie à sa page ; tu la
          vérifies avant qu&apos;elle compte.
        </p>
      ) : (
        <p className="tiny soft">Lecture impossible : {refusal}. Tu peux remplir la fiche à la main.</p>
      )}
      <div className="cluster">
        {canRead && (
          <button
            type="button"
            className="btn primary"
            disabled={busy}
            onClick={async () => {
              if (await run(() => api(`${base(documentId)}/lire`, { body: {} }))) router.push(`/documents/${documentId}/couverture`);
            }}
          >
            Lire le contrat sur place
          </button>
        )}
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={async () => {
            if (await run(() => api(base(documentId), { body: { kind: "contract" } }))) router.push(`/documents/${documentId}/couverture`);
          }}
        >
          Remplir à la main
        </button>
      </div>
      <Feedback error={error} />
    </div>
  );
}

/** « Vérifié » : la valeur proposée a été relue contre sa page. */
export function ConfirmField({ documentId, field, label }: { documentId: string; field: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`${base(documentId)}/verifier`, { body: { field } }), "Valeur vérifiée.")}
      >
        C&apos;est bien ça<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** Garder une des valeurs lues qui se contredisent : elle garde sa page. */
export function PickCandidate({ documentId, field, value, label }: { documentId: string; field: string; value: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`${base(documentId)}/champs`, { method: "PATCH", body: { field, value } }), "Valeur gardée.")}
      >
        Garder celle-ci<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** Corriger ou saisir : une valeur, une date, ou une liste (une ligne par élément). */
export function EditField({
  documentId,
  field,
  label,
  type,
  value,
}: {
  documentId: string;
  field: string;
  label: string;
  type: "text" | "date" | "long" | "list";
  value: string | string[] | null;
}) {
  const { busy, error, notice, run } = useAction();
  const initial = Array.isArray(value) ? value.join("\n") : (value ?? "");
  return (
    <details>
      <summary className="tiny" style={{ cursor: "pointer" }}>
        {initial ? "Corriger" : "Saisir"}
        <span className="sr"> : {label}</span>
      </summary>
      <form
        className="stack"
        style={{ marginTop: 8 }}
        onSubmit={submitHandler(async (data) => {
          const raw = String(data.get("value") ?? "").trim();
          const next =
            type === "list"
              ? raw
                  .split("\n")
                  .map((l) => l.trim())
                  .filter(Boolean)
              : raw || null;
          await run(() => api(`${base(documentId)}/champs`, { method: "PATCH", body: { field, value: next } }), "Valeur enregistrée.");
        })}
      >
        <label className="field">
          <span>
            {label}
            {type === "list" ? " (une ligne par élément)" : ""}
          </span>
          {type === "list" || type === "long" ? (
            <textarea
              className="textarea"
              name="value"
              rows={type === "list" ? 5 : 3}
              defaultValue={initial}
              maxLength={type === "list" ? 15000 : 2000}
            />
          ) : (
            <input className="input" name="value" type={type === "date" ? "date" : "text"} defaultValue={initial} maxLength={2000} />
          )}
        </label>
        <Feedback error={error} notice={notice} />
        <div>
          <button type="submit" className="btn small" disabled={busy}>
            Enregistrer<span className="sr"> : {label}</span>
          </button>
        </div>
      </form>
    </details>
  );
}

/** Un avenant : le rattacher à un contrat (proposé par son numéro), ou l'en détacher. */
export function LinkAmendment({
  documentId,
  contracts,
  current,
  suggestion,
}: {
  documentId: string;
  contracts: { documentId: string; title: string }[];
  current: string | null;
  suggestion: { documentId: string; title: string } | null;
}) {
  const { busy, error, notice, run } = useAction();
  const link = (baseDocumentId: string | null) =>
    run(
      () => api(`${base(documentId)}/avenant`, { method: "PUT", body: { baseDocumentId } }),
      baseDocumentId ? "Avenant rattaché." : "Avenant détaché.",
    );
  return (
    <div className="stack">
      {suggestion && !current && (
        <p className="cluster">
          <span>Même numéro de contrat que « {suggestion.title} ».</span>
          <button type="button" className="btn small" disabled={busy} onClick={() => void link(suggestion.documentId)}>
            Rattacher à ce contrat
          </button>
        </p>
      )}
      <form
        className="cluster"
        onSubmit={submitHandler(async (data) => {
          await link(String(data.get("base") ?? "") || null);
        })}
      >
        <label className="field">
          <span>Contrat de cet avenant</span>
          <select className="select" name="base" defaultValue={current ?? ""}>
            <option value="">Aucun</option>
            {contracts.map((c) => (
              <option key={c.documentId} value={c.documentId}>
                {c.title}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer le rattachement
        </button>
      </form>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** Corriger la nature reconnue : contrat ou avenant. */
export function CoverageKindSwitch({ documentId, kind }: { documentId: string; kind: "contract" | "amendment" }) {
  const { busy, error, run } = useAction();
  const next = kind === "contract" ? "amendment" : "contract";
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`${base(documentId)}/nature`, { method: "PUT", body: { kind: next } }))}
      >
        {next === "amendment" ? "C'est un avenant" : "C'est un contrat"}
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** Relire le PDF : ce qui est vérifié ou saisi ne bouge pas. */
export function ReanalyzeCoverage({ documentId }: { documentId: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`${base(documentId)}/lire`, { body: {} }), "Relu : ce que tu avais vérifié ou saisi est gardé.")}
      >
        Relire le contrat
      </button>
      <Feedback error={error} notice={notice} />
    </span>
  );
}

/** La fin de couverture, une fois vérifiée, devient l'échéance du document (avec son rappel). */
export function ApplyCoverageEnd({ documentId, label }: { documentId: string; label: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`${base(documentId)}/echeance`, { body: {} }), "Échéance posée sur le document.")}
      >
        Mettre l&apos;échéance du {label} sur le document
      </button>
      <Feedback error={error} notice={notice} />
    </span>
  );
}

export function DeleteCoverage({ documentId }: { documentId: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={async () => {
          if (!window.confirm("Supprimer la fiche de couverture ? Le document reste dans le coffre.")) return;
          if (await run(() => api(base(documentId), { method: "DELETE" }), "", { refresh: false })) router.push(`/documents/${documentId}`);
        }}
      >
        Supprimer la fiche
      </button>
      <Feedback error={error} />
    </span>
  );
}
