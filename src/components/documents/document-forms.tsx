"use client";

import { useRouter } from "next/navigation";
import { CATEGORIES, CATEGORY_IDS, MAX_FILE_BYTES, type Category } from "@/domains/documents/format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api, upload } from "../use-api";

/**
 * Formulaires du module Documents : dépôt dans le coffre, fiche d'un
 * document (catégorie, dates, rappel, contexte), suppression, « Réessayer ».
 */
type ContextOption = { id: string; label: string };

function CategorySelect({ name = "categorie", value, only }: { name?: string; value?: Category; only?: readonly Category[] }) {
  return (
    <select className="select" name={name} defaultValue={value ?? "identite"} required>
      {CATEGORY_IDS.filter((c) => !only || only.includes(c)).map((c) => (
        <option key={c} value={c}>
          {CATEGORIES[c]}
        </option>
      ))}
    </select>
  );
}

function ContextSelect({ contexts, value, name = "contexte" }: { contexts: ContextOption[]; value?: string | null; name?: string }) {
  return (
    <select className="select" name={name} defaultValue={value ?? ""}>
      <option value="">Aucun</option>
      {contexts.map((c) => (
        <option key={c.id} value={c.id}>
          {c.label}
        </option>
      ))}
    </select>
  );
}

/** Dépôt d'un fichier dans le coffre chiffré (connexion récente). */
export function VaultUploadForm({ contexts }: { contexts: ContextOption[] }) {
  const { busy, error, notice, run, setError } = useAction();
  const router = useRouter();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const file = data.get("fichier");
        if (file instanceof File && file.size > MAX_FILE_BYTES) {
          setError("Fichier trop lourd : 20 Mo au plus.");
          return;
        }
        let id = "";
        const ok = await run(async () => {
          id = (await upload<{ id: string }>("/api/documents/coffre", data)).id;
        }, "Document rangé dans le coffre.");
        if (ok) {
          form.reset();
          router.push(`/documents/${id}`);
        }
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Fichier (PDF ou photo, 20 Mo au plus)</span>
          <input
            className="input"
            type="file"
            name="fichier"
            required
            accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic"
          />
        </label>
        <label className="field">
          <span>Titre</span>
          <input className="input" name="titre" required maxLength={200} placeholder="Passeport" autoComplete="off" />
        </label>
        <label className="field">
          <span>Catégorie</span>
          <CategorySelect />
        </label>
        <label className="field">
          <span>Contexte</span>
          <ContextSelect contexts={contexts} />
        </label>
        <label className="field">
          <span>Date du document</span>
          <input className="input" type="date" name="date" />
        </label>
        <label className="field">
          <span>Expire le</span>
          <input className="input" type="date" name="expiration" />
        </label>
        <label className="field">
          <span>Prévenir (jours avant)</span>
          <input className="input" type="number" name="rappel" min="1" max="365" defaultValue="30" />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? "Chiffrement…" : "Ranger dans le coffre"}
        </button>
      </div>
    </form>
  );
}

export type DocumentFormData = {
  id: string;
  storage: "vault" | "paperless";
  title: string;
  category: Category;
  documentDate: string | null;
  expiresOn: string | null;
  remindDays: number;
  contextId: string | null;
};

/** Fiche d'un document : ce qui appartient à SYLAS (le reste d'un document Paperless se change dans Paperless). */
export function DocumentEditForm({ document, contexts }: { document: DocumentFormData; contexts: ContextOption[] }) {
  const { busy, error, notice, run } = useAction();
  const vault = document.storage === "vault";
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api(`/api/documents/${document.id}`, {
              method: "PATCH",
              body: {
                ...(vault ? { title: String(data.get("titre") ?? "") } : {}),
                category: String(data.get("categorie")),
                ...(vault ? { documentDate: String(data.get("date") ?? "") || null } : {}),
                expiresOn: String(data.get("expiration") ?? "") || null,
                remindDays: Number(data.get("rappel") ?? 30),
                contextId: String(data.get("contexte") ?? "") || null,
              },
            }),
          "Enregistré.",
        );
      })}
    >
      <div className="form-grid">
        {vault && (
          <label className="field">
            <span>Titre</span>
            <input className="input" name="titre" required maxLength={200} defaultValue={document.title} />
          </label>
        )}
        <label className="field">
          <span>Catégorie</span>
          <CategorySelect
            value={document.category}
            only={vault ? undefined : ["administratif", "facture", "contrat", "garantie", "autre"]}
          />
        </label>
        <label className="field">
          <span>Contexte</span>
          <ContextSelect contexts={contexts} value={document.contextId} />
        </label>
        {vault && (
          <label className="field">
            <span>Date du document</span>
            <input className="input" type="date" name="date" defaultValue={document.documentDate ?? ""} />
          </label>
        )}
        <label className="field">
          <span>Expire le</span>
          <input className="input" type="date" name="expiration" defaultValue={document.expiresOn ?? ""} />
        </label>
        <label className="field">
          <span>Prévenir (jours avant)</span>
          <input className="input" type="number" name="rappel" min="1" max="365" defaultValue={document.remindDays} />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

export function DeleteDocumentButton({ id, title }: { id: string; title: string }) {
  const { busy, error, run } = useAction();
  const router = useRouter();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button
          type="button"
          className="btn danger"
          disabled={busy}
          onClick={async () => {
            if (!window.confirm(`Effacer « ${title} » du coffre ? Le fichier sera supprimé, sans retour possible.`)) return;
            if (await run(() => api(`/api/documents/${id}`, { method: "DELETE" }))) router.push("/documents");
          }}
        >
          Effacer du coffre
        </button>
      </div>
      <Feedback error={error} />
    </div>
  );
}

export function RetryImportButton({ id }: { id: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/documents/imports/${id}/retry`, { body: {} }))}
      >
        Réessayer
      </button>
      <Feedback error={error} />
    </span>
  );
}

/** Branchement de Paperless-ngx (Réglages › Documents). */
export function PaperlessConnectForm({ suggestedPublicUrl, contexts }: { suggestedPublicUrl: string; contexts: ContextOption[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/documents/paperless", {
              body: {
                baseUrl: String(data.get("baseUrl") ?? "") || undefined,
                publicUrl: String(data.get("publicUrl") ?? "") || null,
                token: String(data.get("token") ?? ""),
                contextId: String(data.get("contexte") ?? "") || null,
              },
            }),
          "Paperless est branché : la première lecture démarre dans la minute.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Adresse sur le NAS</span>
          <input className="input mono" name="baseUrl" defaultValue="http://paperless:8000" required />
        </label>
        <label className="field">
          <span>Adresse dans le navigateur</span>
          <input className="input mono" name="publicUrl" defaultValue={suggestedPublicUrl} />
        </label>
        <label className="field">
          <span>Jeton d&apos;API (Paperless › Mon profil)</span>
          <input className="input mono" name="token" required minLength={10} autoComplete="off" spellCheck={false} />
        </label>
        <label className="field">
          <span>Contexte des documents</span>
          <ContextSelect contexts={contexts} />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {busy ? "Essai du jeton…" : "Brancher Paperless"}
        </button>
      </div>
    </form>
  );
}
