"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { checkDoc, renderText, type ComposeDoc } from "@/domains/mail/compose-doc";
import { asksForReply } from "@/domains/mail/followup-rules";
import { sendChecks } from "@/domains/mail/compose-checks";
import { textOnlyLosses, type SendFormat } from "@/domains/mail/send-format";
import { formatRecipients } from "./recipients";
import { api, ApiError, upload } from "../../use-api";
import { WritingScope } from "@/components/writing/style-scope";
import { BlockEditor } from "./block-editor";
import { ComposePreview } from "./compose-preview";
import { AccountField, AttachmentList, OriginalQuote, TextOnlyNotice, useAccountChoice, useImageSources } from "./composer-extras";
import { logoUrl } from "./signature-logo";
import { applySuggestion, SignatureBlock, SignatureSelect, useSignatureSuggestion, type SignatureState } from "./composer-signature";
import { VersionsPanel } from "./versions-panel";

/**
 * Une fenêtre de rédaction (Communication V7, M11) : De, À, Cc / Cci dépliables, Objet, éditeur ; barre du bas avec
 * Envoyer, Insérer un bouton, Aperçu. Chaque brouillon a son identifiant et s'enregistre de lui-même, avec la révision
 * qu'il modifie : une autre fenêtre qui a écrit entre-temps n'est jamais écrasée en silence. Fermer garde le
 * brouillon ; « Supprimer le brouillon » le supprime. Un clic sur Envoyer n'envoie qu'une fois.
 *
 * 07B : la même fenêtre écrit une réponse (compte figé, citation protégée, « Suivre la réponse ») ou un transfert ;
 * le compte d'une nouvelle rédaction est proposé selon le projet et les destinataires ; les contrôles facultatifs
 * (`sendChecks`) tournent en local avant l'envoi ; un compte texte seul demande un accord explicite.
 */
export type ComposeContext = {
  accounts: { id: string; label: string; address: string; contextId: string | null; sendFormat: SendFormat }[];
  projects: { id: string; label: string }[];
  /** Délai de relance d'une réponse suivie, par projet (étape 10A). */
  followUpDays: { default: number; projects: Record<string, number> };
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
  kind: "new" | "reply" | "forward";
  followUp: boolean;
  /** La citation protégée d'une réponse ou d'un transfert, et de quoi faire les contrôles locaux. */
  original: { quote: string; text: string; attachments: number } | null;
  /** Pièces jointes et images du brouillon (07B) ; ce que le compte accepte, en clair. */
  attachments: AttachmentView[];
  attachmentLimit: string;
  /** La signature de ce mail (07C). */
  signature: SignatureState;
};
export type AttachmentView = { id: string; filename: string; mimeType: string; size: number; inline: boolean; fromOriginal: boolean };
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
export { formatRecipients };

/** Aujourd'hui à Bruxelles (AAAA-MM-JJ) : l'année d'une date écrite sans année dans le contrôle jour / date. */
const brusselsToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(new Date());

type Problems = { errors: string[]; warnings: string[]; textOnly: string[] };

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
  const [problems, setProblems] = useState<Problems | null>(null);
  // Une rédaction reprise, une réponse ou un transfert ont déjà leur compte : seul un nouveau mail vierge en reçoit un.
  const [manualAccount, setManualAccount] = useState(Boolean(initial.id) || initial.kind !== "new");
  const [previewText, setPreviewText] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentView[]>(initial.attachments);
  const [attachMessage, setAttachMessage] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  // La barre de mise en forme vit dans la barre du bas (cahier : « Envoyer, joindre, mise en forme… »), hors du défilement.
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");
  const [draftId, setDraftId] = useState(initial.id);
  const state = useRef({ id: initial.id, revision: initial.revision, saving: false, pending: false, dirty: false });
  const formRef = useRef(form);
  const first = useRef(true);
  const autosave = useRef<number | null>(null);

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
      const { composition } = await api<{ composition: { id: string; revision: number; conflict?: boolean } }>("/api/mails/redaction", {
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
          followUp: f.followUp,
          signature: f.signature,
        },
      });
      // Une autre fenêtre a écrit entre-temps : rien n'est écrasé, cette variante est gardée dans les versions.
      if (composition.conflict) {
        report("conflict");
        return false;
      }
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
    autosave.current = timer;
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- save lit l'état par référence
  }, [form]);

  const followDays = (form.contextId && ctx.followUpDays.projects[form.contextId]) || ctx.followUpDays.default;
  const set = (patch: Partial<ComposeInitial>) => setForm((f) => ({ ...f, ...patch }));
  const account = ctx.accounts.find((a) => a.id === form.connectorId);
  const addresses = [form.to, form.cc].flatMap((t) => parseRecipients(t).valid.map((a) => a.address));
  const recipients = addresses.join(",");
  const writingScope = useMemo(
    () => ({ contextId: form.contextId, addresses: recipients ? recipients.split(",") : [] }),
    [form.contextId, recipients],
  );
  const signatureSuggestion = useSignatureSuggestion(
    { connectorId: form.connectorId, contextId: form.contextId, addresses, draftId },
    (sug) =>
      setForm((f) => {
        const signature = applySuggestion(f.signature, sug);
        return signature === f.signature ? f : { ...f, signature };
      }),
  );
  const choice = useAccountChoice(form.kind === "new" ? form.contextId : null, form.kind === "new" ? addresses : []);
  const textOnly = account?.sendFormat === "text";
  const losses = textOnly ? textOnlyLosses(form.document) : [];
  const pickAccount = useCallback((id: string, byHand: boolean) => {
    if (byHand) setManualAccount(true);
    setForm((f) => ({ ...f, connectorId: id }));
  }, []);

  /** Un fichier se joint à un brouillon qui existe : un nouveau mail s'enregistre d'abord. */
  const ensureSaved = async (): Promise<string> => {
    while (state.current.saving) await new Promise((r) => setTimeout(r, 50));
    if (!state.current.id && !(await save())) throw new Error("Le brouillon n'a pas pu être enregistré : réessaie.");
    return state.current.id!;
  };
  const attach = async (file: File, inline: boolean): Promise<AttachmentView> => {
    const id = await ensureSaved();
    const form = new FormData();
    form.append("file", file);
    if (inline) form.append("inline", "1");
    const { attachment } = await upload<{ attachment: AttachmentView }>(`/api/mails/redaction/${id}/pieces`, form);
    setAttachments((list) => [...list, attachment]);
    return attachment;
  };
  const attachFiles = async (files: File[]) => {
    setAttachMessage("");
    for (const file of files) {
      try {
        await attach(file, false);
      } catch (error) {
        setAttachMessage(`« ${file.name} » : ${(error as Error).message}`);
        return;
      }
    }
    setAttachMessage(files.length === 1 ? "Fichier joint." : `${files.length} fichiers joints.`);
  };
  const detach = async (a: AttachmentView) => {
    setAttachMessage("");
    try {
      await api(`/api/mails/redaction/${state.current.id}/pieces/${a.id}/supprimer`, { body: {} });
      setAttachments((list) => list.filter((x) => x.id !== a.id));
      setAttachMessage(`« ${a.filename} » retiré.`);
    } catch (error) {
      setAttachMessage((error as Error).message);
    }
  };
  const pieceSrc = (attachmentId: string) => (draftId ? `/api/mails/redaction/${draftId}/pieces/${attachmentId}` : "");
  const imageIds = form.document.blocks.flatMap((b) => (b.type === "image" ? [b.attachmentId] : []));
  const logoId = form.signature.choice === "none" ? null : (form.signature.logo?.id ?? null);
  const imageSources = useImageSources(preview ? [...imageIds, ...(logoId ? [logoId] : [])] : [], (id) =>
    id === logoId ? logoUrl(id) : pieceSrc(id),
  );
  const files = attachments.filter((a) => !a.inline);

  const keepMine = async () => {
    if (!state.current.id) return;
    try {
      const { composition } = await api<{ composition: { revision: number } }>(`/api/mails/redaction/${state.current.id}`);
      state.current.revision = composition.revision;
      await save();
    } catch (error) {
      setMessage((error as Error).message);
    }
  };

  const trySend = async (confirmed: boolean, acceptTextOnly = false) => {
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
    // Contrôles facultatifs, recalculés à chaque essai (donc après chaque correction), en local.
    const warnings = [
      ...(!form.subject.trim() ? ["Le mail n'a pas d'objet."] : []),
      ...checkDoc(form.document)
        .filter((i) => i.level === "warning")
        .map((i) => i.message),
      ...sendChecks({
        text: renderText(form.document),
        kind: form.kind,
        to: recipients[0]!.valid,
        cc: recipients[1]!.valid,
        bcc: recipients[2]!.valid,
        originalText: form.original?.text ?? null,
        attachments: files.length,
        originalAttachments: Math.max(0, (form.original?.attachments ?? 0) - files.filter((a) => a.fromOriginal).length),
        today: brusselsToday(),
        connectorId: form.connectorId,
        contextId: form.contextId,
        projectUsage: choice.projectUsage,
        accountLabels: Object.fromEntries(ctx.accounts.map((a) => [a.id, a.label])),
      }).map((c) => c.message),
    ];
    const needsTextOnly = losses.length > 0 && !acceptTextOnly;
    if (errors.length || (warnings.length && !confirmed) || needsTextOnly) {
      setProblems({ errors, warnings: confirmed ? [] : warnings, textOnly: needsTextOnly ? losses : [] });
      return;
    }
    setProblems(null);
    setSending(true);
    try {
      // L'enregistrement automatique en attente partirait pendant l'envoi et changerait la révision envoyée.
      if (autosave.current !== null) window.clearTimeout(autosave.current);
      if (state.current.dirty || !state.current.id || state.current.saving) {
        while (state.current.saving) await new Promise((r) => setTimeout(r, 50));
        if (!(await save())) throw new Error("Le brouillon n'a pas pu être enregistré : l'envoi attend.");
      }
      while (state.current.saving) await new Promise((r) => setTimeout(r, 50));
      await api(`/api/mails/redaction/${state.current.id}/envoyer`, {
        body: { revision: state.current.revision, ...(acceptTextOnly ? { acceptTextOnly: true } : {}) },
      });
      onSent();
    } catch (error) {
      setMessage((error as Error).message || "L'envoi n'a pas pu partir.");
      setSending(false);
    }
  };

  const title = form.subject.trim() || (form.kind === "reply" ? "Réponse" : form.kind === "forward" ? "Transfert" : "Nouveau mail");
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
          <AccountField
            accounts={ctx.accounts}
            value={form.connectorId}
            locked={form.kind === "reply"}
            choice={choice}
            manual={manualAccount}
            onPick={pickAccount}
          />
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
        {textOnly && (
          <TextOnlyNotice
            losses={losses}
            onPreview={() => {
              setPreviewText(true);
              setPreview(true);
            }}
          />
        )}
        <WritingScope value={writingScope}>
          <BlockEditor
            doc={form.document}
            onChange={(document) => set({ document })}
            insertSignal={insertSignal}
            label={`Message : ${title}`}
            images={{ upload: async (file) => (await attach(file, true)).id, src: pieceSrc }}
            toolbarHost={toolbarHost}
          />
        </WritingScope>
        <SignatureBlock
          state={form.signature}
          ambiguous={Boolean(signatureSuggestion?.choice.ambiguous) && form.signature.choice === "auto"}
          textOnly={textOnly}
          onChange={(signature) => set({ signature })}
        />
        <AttachmentList
          attachments={files}
          limit={initial.attachmentLimit}
          message={attachMessage}
          onRemove={(a) => void detach(attachments.find((x) => x.id === a.id)!)}
        />
        {form.kind !== "new" && form.original && <OriginalQuote kind={form.kind} quote={form.original.quote} />}
        {form.kind !== "forward" && (
          <>
            <label className="toggle composer-follow">
              <input type="checkbox" checked={form.followUp} onChange={(e) => set({ followUp: e.target.checked })} />
              <span>
                Suivre la réponse (tâche en attente, relance proposée après {followDays} jour{followDays > 1 ? "s" : ""})
              </span>
            </label>
            {/* Proposé quand le texte pose une question ; jamais coché à sa place. */}
            {!form.followUp && asksForReply(renderText(form.document)) && (
              <p className="tiny muted" role="status">
                Ton mail attend une réponse : tu peux la suivre.
              </p>
            )}
          </>
        )}
      </div>
      {problems && (
        <div className="composer-problems" role="alert">
          {problems.errors.length > 0 ? <p>Avant d&apos;envoyer :</p> : problems.warnings.length > 0 ? <p>À vérifier :</p> : null}
          {problems.errors.length + problems.warnings.length > 0 && (
            <ul>
              {[...problems.errors, ...problems.warnings].map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          )}
          {problems.errors.length === 0 && problems.textOnly.length > 0 && (
            <>
              <p>Ce compte n&apos;envoie que du texte :</p>
              <ul>
                {problems.textOnly.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            </>
          )}
          <div className="cluster">
            <button type="button" className="btn small" onClick={() => setProblems(null)}>
              Corriger
            </button>
            {problems.errors.length === 0 && problems.textOnly.length > 0 && (
              <>
                <button
                  type="button"
                  className="btn small"
                  onClick={() => {
                    setPreviewText(true);
                    setPreview(true);
                  }}
                >
                  Voir l&apos;aperçu en texte seul
                </button>
                {form.kind !== "reply" && ctx.accounts.length > 1 && (
                  <button type="button" className="btn small" onClick={() => setProblems(null)}>
                    Changer de compte
                  </button>
                )}
                <button type="button" className="btn small primary" onClick={() => void trySend(true, true)}>
                  Envoyer en texte seul
                </button>
              </>
            )}
            {problems.errors.length === 0 && problems.textOnly.length === 0 && (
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
      <div ref={setToolbarHost} className="composer-format-slot" />
      <footer className="composer-footer cluster">
        <button type="button" className="btn primary" disabled={sending} onClick={() => void trySend(false)}>
          {sending ? "Envoi…" : "Envoyer"}
        </button>
        <button type="button" className="btn small" onClick={() => fileInput.current?.click()}>
          Joindre un fichier
        </button>
        <input
          ref={fileInput}
          type="file"
          multiple
          hidden
          onChange={(e) => {
            const chosen = [...(e.target.files ?? [])];
            e.target.value = "";
            if (chosen.length) void attachFiles(chosen);
          }}
        />
        <button type="button" className="btn small" onClick={() => setInsertSignal((n) => n + 1)}>
          Insérer un bouton
        </button>
        <button type="button" className="btn small" onClick={() => setPreview(true)}>
          Aperçu
        </button>
        <button type="button" className="btn small" disabled={!draftId} onClick={() => setVersionsOpen(true)}>
          Versions
        </button>
        <SignatureSelect
          accountLabel={account?.label ?? "compte"}
          state={form.signature}
          suggestion={signatureSuggestion}
          projects={ctx.projects}
          onChange={(signature) => set({ signature })}
        />
        <span className="grow" />
        {draftId && (
          <button
            type="button"
            className="btn small danger"
            onClick={async () => {
              if (!window.confirm("Supprimer ce brouillon ?")) return;
              // Un refus du serveur ou une coupure de réseau se dit dans la fenêtre, pas dans une alerte de la page.
              try {
                await api(`/api/mails/redaction/${draftId}/supprimer`, { body: {} });
                onDiscarded();
              } catch (error) {
                setMessage((error as Error).message);
              }
            }}
          >
            Supprimer le brouillon
          </button>
        )}
      </footer>
      <ComposePreview
        open={preview}
        onClose={() => {
          setPreview(false);
          setPreviewText(false);
        }}
        textOnly={textOnly}
        startOnText={previewText}
        quote={form.original?.quote ?? null}
        signature={
          form.signature.choice === "none" || !form.signature.body
            ? null
            : { body: form.signature.body, runs: form.signature.runs, logo: form.signature.logo }
        }
        images={imageSources}
        attachments={files}
        doc={form.document}
        subject={form.subject}
        from={account ? `${account.label} <${account.address}>` : ""}
        to={formatRecipients(parseRecipients(form.to).valid)}
      />
      <VersionsPanel
        open={versionsOpen}
        onClose={() => setVersionsOpen(false)}
        draftId={draftId}
        revision={() => state.current.revision}
        onRestored={(result) => {
          state.current.revision = result.revision;
          setForm((f) => ({ ...f, subject: result.subject, document: result.document }));
          setMessage(result.warnings.length ? `Version restaurée. À vérifier : ${result.warnings.join(" ")}` : "Version restaurée.");
        }}
      />
    </section>
  );
}
