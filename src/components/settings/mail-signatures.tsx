"use client";

import { useState } from "react";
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

export function MailSignatures({
  accounts,
  projects,
  signatures,
}: {
  accounts: { id: string; label: string; address: string }[];
  projects: { id: string; label: string }[];
  signatures: Signature[];
}) {
  const [adding, setAdding] = useState<Record<string, { contextId: string; kind: "full" | "short" } | undefined>>({});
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
        const projectSignatures = mine.filter((s) => s.contextId);
        const draft = adding[a.id];
        return (
          <section key={a.id} className="stack" aria-labelledby={`signatures-${a.id}`}>
            <h3 id={`signatures-${a.id}`} className="tiny">
              {a.label} — {a.address}
            </h3>
            <div className="g">
              {(["full", "short"] as const).map((kind) => (
                <div key={kind} style={{ gridColumn: "span 6" }}>
                  <SignatureForm
                    connectorId={a.id}
                    contextId={null}
                    kind={kind}
                    existing={mine.find((s) => !s.contextId && s.kind === kind)}
                    label={`${KIND[kind]} (${a.label})`}
                    logos={logos}
                  />
                </div>
              ))}
            </div>
            {projectSignatures.map((s) => (
              <SignatureForm
                key={s.id}
                connectorId={a.id}
                contextId={s.contextId}
                kind={s.kind}
                existing={s}
                label={`${KIND[s.kind]} — ${projectLabel(s.contextId!)} (${a.label})`}
                logos={logos}
              />
            ))}
            {projects.length > 0 &&
              (draft ? (
                <div className="stack">
                  <div className="cluster">
                    <label className="field">
                      <span>Projet</span>
                      <select
                        className="select"
                        value={draft.contextId}
                        onChange={(e) => setAdding((x) => ({ ...x, [a.id]: { ...draft, contextId: e.target.value } }))}
                      >
                        {projects.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.label}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="field">
                      <span>Genre</span>
                      <select
                        className="select"
                        value={draft.kind}
                        onChange={(e) => setAdding((x) => ({ ...x, [a.id]: { ...draft, kind: e.target.value as "full" | "short" } }))}
                      >
                        <option value="full">Complète</option>
                        <option value="short">Courte</option>
                      </select>
                    </label>
                  </div>
                  <SignatureForm
                    key={`${draft.contextId}-${draft.kind}`}
                    connectorId={a.id}
                    contextId={draft.contextId}
                    kind={draft.kind}
                    existing={mine.find((s) => s.contextId === draft.contextId && s.kind === draft.kind)}
                    label={`${KIND[draft.kind]} — ${projectLabel(draft.contextId)} (${a.label})`}
                    logos={logos}
                  />
                </div>
              ) : (
                <button
                  type="button"
                  className="btn small"
                  onClick={() => setAdding((x) => ({ ...x, [a.id]: { contextId: projects[0]!.id, kind: "full" } }))}
                >
                  Ajouter une signature de projet<span className="sr"> pour {a.label}</span>
                </button>
              ))}
          </section>
        );
      })}
    </div>
  );
}
