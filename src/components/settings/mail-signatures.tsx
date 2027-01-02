"use client";

import { useState } from "react";
import { DialogButton } from "../add-menu";
import { signatureRuns, type Run, type SignatureLogo } from "@/domains/mail/compose-doc";
import { SignatureEditor } from "../mail/composer/signature-editor";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { draftOf, LogoField, storeLogo, type LogoDraft } from "./signature-logo-field";

/**
 * Les signatures d'Alex (Communication V7, 11.3), dans Réglages › Mails : pour chaque compte, une complète et une
 * courte communes, et au besoin celles d'un projet. SYLAS les propose dans la fenêtre de rédaction selon le fil et les
 * destinataires ; il n'écrit jamais une signature à ta place.
 */
type Signature = {
  id: string;
  connectorId: string;
  contextId: string | null;
  kind: "full" | "short";
  body: string;
  runs: Run[] | null;
  logo: SignatureLogo | null;
};
const KIND = { full: "Complète", short: "Courte" } as const;

function SignatureForm({
  connectorId,
  contextId,
  kind,
  existing,
  label,
  logos,
}: {
  connectorId: string;
  contextId: string | null;
  kind: "full" | "short";
  existing: Signature | undefined;
  label: string;
  /** Les logos des autres signatures : on les reprend sans les redéposer. */
  logos: SignatureLogo[];
}) {
  const { busy, error, notice, run } = useAction();
  const [value, setValue] = useState<{ body: string; runs: Run[] }>(() => ({ body: existing?.body ?? "", runs: signatureRuns(existing) }));
  const [logo, setLogo] = useState<LogoDraft | null>(() => draftOf(existing?.logo ?? null));
  return (
    <form
      className="stack signature-form"
      onSubmit={(e) => {
        e.preventDefault();
        // Les blancs du début et de la fin ne comptent pas : le texte et ses styles sont rognés ensemble.
        const runs = signatureRuns(value);
        const body = runs.map((r) => r.text).join("");
        void run(async () => {
          const stored = await storeLogo(logo);
          await api("/api/mails/signatures", { body: { connectorId, contextId, kind, body, runs, logo: stored } });
          setLogo(draftOf(stored));
        }, "Signature enregistrée.");
      }}
    >
      <div className="field">
        <span aria-hidden="true">{label}</span>
        <SignatureEditor label={label} value={value.runs} onChange={setValue} />
      </div>
      <LogoField label={label} value={logo} logos={logos} onChange={setLogo} />
      <div className="cluster">
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer<span className="sr"> : {label}</span>
        </button>
        {existing && (
          <button
            type="button"
            className="btn small danger"
            disabled={busy}
            onClick={() => void run(() => api(`/api/mails/signatures/${existing.id}/supprimer`, { body: {} }), "Signature supprimée.")}
          >
            Supprimer<span className="sr"> : {label}</span>
          </button>
        )}
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Ce qu'une ligne dit d'une signature sans l'ouvrir : ses premières lignes, et si elle porte un logo. */
function preview(signature: Signature | undefined): string {
  if (!signature) return "Pas encore écrite";
  const lines = signature.body
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
  const text = lines.slice(0, 2).join(" · ");
  const short = text.length > 90 ? `${text.slice(0, 89)}…` : text;
  return [short || "Sans texte", signature.logo ? "avec logo" : ""].filter(Boolean).join(" · ");
}

/**
 * Une signature sur une ligne, et son bouton (règle 8 des Réglages, 01/01/2027) : l'éditeur et le logo s'ouvrent dans
 * une fenêtre au lieu de rester ouverts dans la page — deux éditeurs par boîte, c'était la moitié de la page.
 */
function SignatureRow({
  name,
  existing,
  ...form
}: {
  name: string;
  connectorId: string;
  contextId: string | null;
  kind: "full" | "short";
  existing: Signature | undefined;
  label: string;
  logos: SignatureLogo[];
}) {
  return (
    <li className="row">
      <span className="stack" style={{ gap: 2 }}>
        <span>{name}</span>
        <span className="tiny soft">{preview(existing)}</span>
      </span>
      <span className="cluster">
        <DialogButton label={existing ? "Modifier" : "Écrire"} hidden={` : ${form.label}`} title={`Signature : ${form.label}`} wide>
          <SignatureForm existing={existing} {...form} />
        </DialogButton>
      </span>
    </li>
  );
}

/** Une signature de projet à créer : le projet et le genre se choisissent dans la fenêtre, au-dessus de l'éditeur. */
function ProjectSignatureDraft({
  connectorId,
  account,
  projects,
  mine,
  logos,
}: {
  connectorId: string;
  account: string;
  projects: { id: string; label: string }[];
  mine: Signature[];
  logos: SignatureLogo[];
}) {
  const [draft, setDraft] = useState<{ contextId: string; kind: "full" | "short" }>({ contextId: projects[0]!.id, kind: "full" });
  const project = projects.find((p) => p.id === draft.contextId)?.label ?? draft.contextId;
  return (
    <div className="stack">
      <div className="cluster">
        <label className="field">
          <span>Projet</span>
          <select className="select" value={draft.contextId} onChange={(e) => setDraft({ ...draft, contextId: e.target.value })}>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Genre</span>
          <select className="select" value={draft.kind} onChange={(e) => setDraft({ ...draft, kind: e.target.value as "full" | "short" })}>
            <option value="full">Complète</option>
            <option value="short">Courte</option>
          </select>
        </label>
      </div>
      <SignatureForm
        key={`${draft.contextId}-${draft.kind}`}
        connectorId={connectorId}
        contextId={draft.contextId}
        kind={draft.kind}
        existing={mine.find((s) => s.contextId === draft.contextId && s.kind === draft.kind)}
        label={`${KIND[draft.kind]} — ${project} (${account})`}
        logos={logos}
      />
    </div>
  );
}

export function MailSignatures({
  accounts,
  projects,
  signatures,
}: {
  accounts: { id: string; label: string; address: string }[];
  projects: { id: string; label: string }[];
  signatures: Signature[];
}) {
  if (!accounts.length) return <p className="soft">Branche d&apos;abord une boîte pour lui donner une signature.</p>;
  const logos = [...new Map(signatures.flatMap((s) => (s.logo ? [[s.logo.id, s.logo] as const] : []))).values()];
  const projectLabel = (id: string) => projects.find((p) => p.id === id)?.label ?? id;
  return (
    <div className="stack" style={{ gap: 24 }}>
      <p className="tiny muted">
        Une signature complète pour un premier contact, une courte pour la suite d&apos;un fil. Ce que tu écris ici part tel quel : SYLAS
        n&apos;ajoute ni fonction ni coordonnées.
      </p>
      {accounts.map((a) => {
        const mine = signatures.filter((s) => s.connectorId === a.id);
        return (
          <section key={a.id} className="stack" aria-labelledby={`signatures-${a.id}`}>
            <h3 id={`signatures-${a.id}`} className="tiny">
              {a.label} — {a.address}
            </h3>
            <ul className="list">
              {(["full", "short"] as const).map((kind) => (
                <SignatureRow
                  key={kind}
                  name={KIND[kind]}
                  connectorId={a.id}
                  contextId={null}
                  kind={kind}
                  existing={mine.find((s) => !s.contextId && s.kind === kind)}
                  label={`${KIND[kind]} (${a.label})`}
                  logos={logos}
                />
              ))}
              {mine
                .filter((s) => s.contextId)
                .map((s) => (
                  <SignatureRow
                    key={s.id}
                    name={`${KIND[s.kind]} — ${projectLabel(s.contextId!)}`}
                    connectorId={a.id}
                    contextId={s.contextId}
                    kind={s.kind}
                    existing={s}
                    label={`${KIND[s.kind]} — ${projectLabel(s.contextId!)} (${a.label})`}
                    logos={logos}
                  />
                ))}
            </ul>
            {projects.length > 0 && (
              <div className="cluster">
                <DialogButton
                  label="Ajouter une signature de projet"
                  hidden={` pour ${a.label}`}
                  title="Signature de projet"
                  subtitle={`${a.label} — ${a.address}`}
                  wide
                >
                  <ProjectSignatureDraft connectorId={a.id} account={a.label} projects={projects} mine={mine} logos={logos} />
                </DialogButton>
              </div>
            )}
          </section>
        );
      })}
    </div>
  );
}
