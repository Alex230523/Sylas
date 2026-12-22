"use client";

import { useEffect, useRef, useState } from "react";
import { checkDoc, renderText, type ComposeDoc } from "@/domains/mail/compose-doc";
import { api, ApiError } from "../../use-api";
import { BlockEditor } from "./block-editor";
import { ComposePreview } from "./compose-preview";

/**
 * Une fenêtre de rédaction (Communication V7, M11) : De, À, Cc / Cci dépliables, Objet, éditeur ; barre du bas avec
 * Envoyer, Insérer un bouton, Aperçu. Chaque brouillon a son identifiant et s'enregistre de lui-même, avec la révision
 * qu'il modifie : une autre fenêtre qui a écrit entre-temps n'est jamais écrasée en silence. Fermer garde le
 * brouillon ; « Supprimer le brouillon » le supprime. Un clic sur Envoyer n'envoie qu'une fois.
 */
export type ComposeContext = {
  accounts: { id: string; label: string; address: string; contextId: string | null }[];
  projects: { id: string; label: string }[];
};
export type ComposeInitial = {
  id: string | null;
  revision: number;
  connectorId: string;
  to: string;
  cc: string;
  bcc: string;
  subject: string;
  document: ComposeDoc;
  contextId: string | null;
};
export type SaveState = "idle" | "saving" | "saved" | "error" | "conflict";

type Address = { name: string | null; address: string };
const EMAIL = /^[^\s@<>(),;:"]+@[^\s@<>(),;:"]+\.[^\s@<>(),;:"]+$/;

/** « Nom <a@b>, c@d » → adresses valides, et ce qui n'en est pas une (à corriger avant l'envoi). */
export function parseRecipients(text: string): { valid: Address[]; invalid: string[] } {
  const valid: Address[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[,;\n]/)) {
    const part = raw.trim();
    if (!part) continue;
    const m = /^(.*)<([^>]+)>$/.exec(part);
    const address = (m ? m[2]! : part).trim();
    if (EMAIL.test(address)) valid.push({ name: m ? m[1]!.trim().replace(/^"|"$/g, "") || null : null, address: address.toLowerCase() });
    else invalid.push(part);
  }
  return { valid, invalid };
}
export const formatRecipients = (list: Address[]) => list.map((a) => (a.name ? `${a.name} <${a.address}>` : a.address)).join(", ");

const SAVE_LABELS: Record<SaveState, string> = {
  idle: "Pas encore enregistré",
  saving: "Enregistrement…",
  saved: "Enregistré",
  error: "Échec de l'enregistrement",
  conflict: "Modifié ailleurs",
};

export function ComposerWindow({
  initial,
  ctx,
  maximized,
  onToggleMaximize,
  onMinimize,
  onClose,
  onSaved,
  onSent,
  onDiscarded,
}: {
  initial: ComposeInitial;
  ctx: ComposeContext;
  maximized: boolean;
  onToggleMaximize: () => void;
  onMinimize: () => void;
  onClose: () => void;
  onSaved: (id: string, subject: string, state: SaveState) => void;
  onSent: () => void;
  onDiscarded: () => void;
}) {
  const [form, setForm] = useState(initial);
  const [showCopies, setShowCopies] = useState(Boolean(initial.cc || initial.bcc));
  const [saveState, setSaveState] = useState<SaveState>(initial.id ? "saved" : "idle");
  const [insertSignal, setInsertSignal] = useState(0);
  const [preview, setPreview] = useState(false);
  const [problems, setProblems] = useState<{ errors: string[]; warnings: string[] } | null>(null);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [draftId, setDraftId] = useState(initial.id);
  const state = useRef({ id: initial.id, revision: initial.revision, saving: false, pending: false, dirty: false });
  const formRef = useRef(form);
  const first = useRef(true);

  const report = (next: SaveState) => {
    setSaveState(next);
    if (state.current.id) onSaved(state.current.id, formRef.current.subject, next);
  };

  /** Enregistre l'état courant ; un enregistrement demandé pendant un autre part juste après lui. */
  const save = async (): Promise<boolean> => {
    if (state.current.saving) {
      state.current.pending = true;
      return false;
    }
    state.current.saving = true;
    state.current.dirty = false;
    report("saving");
    const f = formRef.current;
    try {
      const { composition } = await api<{ composition: { id: string; revision: number } }>("/api/mails/redaction", {
        body: {
          ...(state.current.id ? { id: state.current.id } : {}),
          revision: state.current.revision,
          connectorId: f.connectorId,
          to: parseRecipients(f.to).valid,
          cc: parseRecipients(f.cc).valid,
          bcc: parseRecipients(f.bcc).valid,
          subject: f.subject,
          document: f.document,
          contextId: f.contextId,
        },
      });
      state.current.id = composition.id;
      state.current.revision = composition.revision;
      setDraftId(composition.id);
      report("saved");
      return true;
    } catch (error) {
      report(error instanceof ApiError && error.code === "CONFLICT" ? "conflict" : "error");
      return false;
    } finally {
      state.current.saving = false;
      if (state.current.pending) {
        state.current.pending = false;
        void save();
      }
    }
  };

  // Enregistrement automatique une seconde après la dernière modification.
  useEffect(() => {
    formRef.current = form;
    if (first.current) {
      first.current = false;
      return;
    }
    state.current.dirty = true;
    const timer = window.setTimeout(() => void save(), 1000);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save lit l'état par référence
  }, [form]);

  const set = (patch: Partial<ComposeInitial>) => setForm((f) => ({ ...f, ...patch }));
  const account = ctx.accounts.find((a) => a.id === form.connectorId);

  const keepMine = async () => {
    if (!state.current.id) return;
    const { composition } = await api<{ composition: { revision: number } }>(`/api/mails/redaction/${state.current.id}`);
    state.current.revision = composition.revision;
    await save();
  };

  const trySend = async (confirmed: boolean) => {
    setMessage("");
    const recipients = [form.to, form.cc, form.bcc].map(parseRecipients);
    const errors = [
      ...recipients.flatMap((r) => r.invalid.map((i) => `Adresse à corriger : « ${i} ».`)),
      ...(recipients.every((r) => r.valid.length === 0) ? ["Ajoute au moins un destinataire."] : []),
      ...(!renderText(form.document).trim() ? ["Le message est vide."] : []),
      ...checkDoc(form.document)
        .filter((i) => i.level === "error")
        .map((i) => i.message),
    ];
    const warnings = [
      ...(!form.subject.trim() ? ["Le mail n'a pas d'objet."] : []),
      ...checkDoc(form.document)
        .filter((i) => i.level === "warning")
        .map((i) => i.message),
    ];
    if (errors.length || (warnings.length && !confirmed)) {
      setProblems({ errors, warnings });
      return;
    }
    setProblems(null);
    setSending(true);
    try {
      if (state.current.dirty || !state.current.id || state.current.saving) {
        while (state.current.saving) await new Promise((r) => setTimeout(r, 50));
        if (!(await save())) throw new Error("Le brouillon n'a pas pu être enregistré : l'envoi attend.");
      }
      await api(`/api/mails/redaction/${state.current.id}/envoyer`, { body: { revision: state.current.revision } });
      onSent();
    } catch (error) {
      setMessage((error as Error).message || "L'envoi n'a pas pu partir.");
      setSending(false);
    }
  };

  const title = form.subject.trim() || "Nouveau mail";
  return (
    <section
      className="composer-window"
      data-maximized={maximized ? "yes" : undefined}
      aria-labelledby={`composer-${initial.id ?? "nouveau"}`}
    >
      <header className="composer-bar">
        <h2 id={`composer-${initial.id ?? "nouveau"}`} className="truncate">
          {title}
        </h2>
        <span className={`tiny composer-save`} data-state={saveState} role="status">
          {SAVE_LABELS[saveState]}
        </span>
        <div className="cluster composer-window-tools">
          <button type="button" className="btn small" onClick={onMinimize}>
            Réduire
          </button>
          <button type="button" className="btn small" onClick={onToggleMaximize}>
            {maximized ? "Restaurer" : "Agrandir"}
          </button>
          <button
            type="button"
            className="btn small"
            onClick={async () => {
              if (state.current.dirty) await save();
              onClose();
            }}
          >
            Fermer<span className="sr"> en gardant le brouillon</span>
          </button>
        </div>
      </header>
      {saveState === "conflict" && (
        <p className="composer-alert" role="alert">
          Ce brouillon a été modifié dans une autre fenêtre.{" "}
          <button type="button" className="btn small" onClick={() => void keepMine()}>
            Garder ma version
          </button>
        </p>
      )}
      {saveState === "error" && (
        <p className="composer-alert" role="alert">
          L&apos;enregistrement a échoué ; ton texte est toujours là.{" "}
          <button type="button" className="btn small" onClick={() => void save()}>
            Réessayer
          </button>
        </p>
      )}
      <div className="composer-body">
        <div className="composer-fields">
          <label className="composer-field">
            <span>De</span>
            <select className="select" value={form.connectorId} onChange={(e) => set({ connectorId: e.target.value })}>
              {ctx.accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.label} — {a.address}
                </option>
              ))}
            </select>
          </label>
          <label className="composer-field">
            <span>À</span>
            <input className="input" value={form.to} onChange={(e) => set({ to: e.target.value })} placeholder="nom@exemple.be, …" />
          </label>
          {!showCopies ? (
            <button type="button" className="btn small composer-copies" onClick={() => setShowCopies(true)}>
              Cc / Cci
            </button>
          ) : (
            <>
              <label className="composer-field">
                <span>Cc</span>
                <input className="input" value={form.cc} onChange={(e) => set({ cc: e.target.value })} />
              </label>
              <label className="composer-field">
                <span>Cci</span>
                <input className="input" value={form.bcc} onChange={(e) => set({ bcc: e.target.value })} />
              </label>
            </>
          )}
          <label className="composer-field">
            <span>Objet</span>
            <input className="input" value={form.subject} maxLength={500} onChange={(e) => set({ subject: e.target.value })} />
          </label>
          {ctx.projects.length > 0 && (
            <label className="composer-field">
              <span>Projet</span>
              <select className="select" value={form.contextId ?? ""} onChange={(e) => set({ contextId: e.target.value || null })}>
                <option value="">Aucun</option>
                {ctx.projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <BlockEditor
          doc={form.document}
          onChange={(document) => set({ document })}
          insertSignal={insertSignal}
          label={`Message : ${title}`}
        />
      </div>
      {problems && (
        <div className="composer-problems" role="alert">
          {problems.errors.length > 0 ? <p>Avant d&apos;envoyer :</p> : <p>À vérifier :</p>}
          <ul>
            {[...problems.errors, ...problems.warnings].map((p) => (
              <li key={p}>{p}</li>
            ))}
          </ul>
          <div className="cluster">
            <button type="button" className="btn small" onClick={() => setProblems(null)}>
              Corriger
            </button>
            {problems.errors.length === 0 && (
              <button type="button" className="btn small primary" onClick={() => void trySend(true)}>
                Poursuivre l&apos;envoi
              </button>
            )}
          </div>
        </div>
      )}
      {message && (
        <p className="composer-alert" role="alert">
          {message}
        </p>
      )}
      <footer className="composer-footer cluster">
        <button type="button" className="btn primary" disabled={sending} onClick={() => void trySend(false)}>
          {sending ? "Envoi…" : "Envoyer"}
        </button>
        <button type="button" className="btn small" onClick={() => setInsertSignal((n) => n + 1)}>
          Insérer un bouton
        </button>
        <button type="button" className="btn small" onClick={() => setPreview(true)}>
          Aperçu
        </button>
        <span className="grow" />
        {draftId && (
          <button
            type="button"
            className="btn small danger"
            onClick={async () => {
              if (!window.confirm("Supprimer ce brouillon ?")) return;
              await api(`/api/mails/redaction/${draftId}/supprimer`, { body: {} });
              onDiscarded();
            }}
          >
            Supprimer le brouillon
          </button>
        )}
      </footer>
      <ComposePreview
        open={preview}
        onClose={() => setPreview(false)}
        doc={form.document}
        subject={form.subject}
        from={account ? `${account.label} <${account.address}>` : ""}
        to={formatRecipients(parseRecipients(form.to).valid)}
      />
    </section>
  );
}
