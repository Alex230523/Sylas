"use client";

import { useEffect, useRef, useState } from "react";
import type { AccountChoice } from "@/domains/mail/account-choice";
import { api } from "../../use-api";

/**
 * Les morceaux de la fenêtre de rédaction propres à 07B : le champ De (figé pour une réponse, proposé selon le projet
 * et les destinataires pour une nouvelle rédaction, avec un choix visible en cas de conflit), la citation protégée
 * d'une réponse ou d'un transfert, et l'avertissement d'un compte qui n'envoie que du texte.
 */
export type ComposeAccount = { id: string; label: string; address: string; contextId: string | null };

const NO_CHOICE: AccountChoice = { suggested: null, reason: null, conflict: [], projectUsage: [] };

/**
 * Le compte proposé selon le projet et les destinataires. Il ne remplace jamais une sélection faite à la main
 * (`manual`) ; en conflit, rien n'est choisi : l'écran montre les deux comptes et leur raison.
 */
export function useAccountChoice(contextId: string | null, addresses: string[]): AccountChoice {
  const [choice, setChoice] = useState<AccountChoice>(NO_CHOICE);
  const key = `${contextId ?? ""}|${addresses.join(",")}`;
  useEffect(() => {
    if (!contextId && !addresses.length) return;
    const params = new URLSearchParams();
    if (contextId) params.set("projet", contextId);
    for (const a of addresses.slice(0, 50)) params.append("a", a);
    let alive = true;
    // Un petit délai : la frappe d'une adresse ne déclenche pas une requête par lettre.
    const timer = window.setTimeout(() => {
      api<AccountChoice>(`/api/mails/redaction/compte?${params}`)
        .then((c) => alive && setChoice(c))
        .catch(() => {});
    }, 400);
    return () => {
      alive = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la clé résume projet et adresses
  }, [key]);
  return contextId || addresses.length ? choice : NO_CHOICE;
}

export function AccountField({
  accounts,
  value,
  locked,
  choice,
  manual,
  onPick,
}: {
  accounts: ComposeAccount[];
  value: string;
  /** Une réponse part du compte qui a reçu le mail. */
  locked: boolean;
  choice: AccountChoice;
  manual: boolean;
  onPick: (id: string, byHand: boolean) => void;
}) {
  const current = accounts.find((a) => a.id === value);
  const applied = useRef<string | null>(null);
  // Le compte proposé s'applique une fois par proposition, et jamais par-dessus un choix fait à la main.
  useEffect(() => {
    if (locked || manual || !choice.suggested || choice.suggested === value || applied.current === choice.suggested) return;
    applied.current = choice.suggested;
    onPick(choice.suggested, false);
  }, [choice.suggested, locked, manual, value, onPick]);

  if (locked)
    return (
      <p className="composer-field composer-from">
        <span>De</span>
        <span className="truncate">
          {current ? `${current.label} — ${current.address}` : value}
          <span className="tiny muted"> · compte qui a reçu le mail</span>
        </span>
      </p>
    );
  const label = (id: string) => accounts.find((a) => a.id === id)?.label ?? id;
  return (
    <>
      <label className="composer-field">
        <span>De</span>
        <select className="select" value={value} onChange={(e) => onPick(e.target.value, true)}>
          {accounts.map((a) => (
            <option key={a.id} value={a.id}>
              {a.label} — {a.address}
            </option>
          ))}
        </select>
      </label>
      {!manual && choice.conflict.length > 0 && (
        <div className="composer-account-conflict" role="group" aria-label="Choisir le compte d'envoi">
          <p className="tiny">Le projet et les destinataires désignent deux comptes : lequel ?</p>
          <div className="cluster">
            {choice.conflict.map((c) => (
              <button
                key={c.connectorId}
                type="button"
                className="btn small"
                aria-pressed={value === c.connectorId}
                onClick={() => onPick(c.connectorId, true)}
              >
                {label(c.connectorId)}
                <span className="tiny muted"> · {c.reason}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      {!manual && choice.suggested === value && choice.reason && (
        <p className="tiny muted composer-account-note" role="status">
          Compte proposé : {choice.reason.charAt(0).toLowerCase() + choice.reason.slice(1)}.
        </p>
      )}
    </>
  );
}

/** La citation protégée : elle part telle quelle sous le texte, et ne se modifie pas ici. */
export function OriginalQuote({ kind, quote }: { kind: "reply" | "forward"; quote: string }) {
  return (
    <div className="composer-original">
      <details>
        <summary className="tiny">
          {kind === "reply" ? "Message d'origine, cité sous ta réponse" : "Message transféré, sous ton texte"} (non modifiable)
        </summary>
        <pre className="composer-original-text">{quote}</pre>
      </details>
    </div>
  );
}

const sizeLabel = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / 1024 / 1024).toLocaleString("fr-BE", { maximumFractionDigits: 1 })} Mo`
    : `${Math.max(1, Math.round(bytes / 1024))} Ko`;

/** Les pièces jointes du mail (hors images du texte) : nom, taille, origine, « Retirer ». */
export function AttachmentList({
  attachments,
  limit,
  message,
  onRemove,
}: {
  attachments: { id: string; filename: string; size: number; fromOriginal: boolean }[];
  limit: string;
  message: string;
  onRemove: (a: { id: string; filename: string; size: number; fromOriginal: boolean }) => void;
}) {
  return (
    <div className="composer-attachments">
      {attachments.length > 0 && (
        <ul className="cluster" aria-label="Pièces jointes">
          {attachments.map((a) => (
            <li key={a.id} className="chip composer-attachment">
              <span className="truncate">{a.filename}</span>
              <span className="tiny muted">
                {" "}
                · {sizeLabel(a.size)}
                {a.fromOriginal ? " · du mail transféré" : ""}
              </span>
              <button type="button" className="btn small" onClick={() => onRemove(a)}>
                Retirer<span className="sr"> « {a.filename} »</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {limit && attachments.length > 0 && <p className="tiny muted">Ce compte accepte {limit}.</p>}
      {message && (
        <p className="tiny" role="status">
          {message}
        </p>
      )}
    </div>
  );
}

/**
 * Les images du texte en adresses `data:` pour l'aperçu : son cadre isolé (sans origine) ne peut pas lire les fichiers
 * de SYLAS, et rien ne doit passer par une adresse publique. Chargées à l'ouverture de l'aperçu seulement.
 */
export function useImageSources(ids: string[], src: (id: string) => string): Record<string, string> {
  const [sources, setSources] = useState<Record<string, string>>({});
  const key = ids.join(",");
  useEffect(() => {
    let alive = true;
    for (const id of ids) {
      if (sources[id] || !src(id)) continue;
      void fetch(src(id), { credentials: "same-origin" })
        .then((r) => (r.ok ? r.blob() : null))
        .then(
          (blob) =>
            blob &&
            new Promise<string>((resolve) => {
              const reader = new FileReader();
              reader.onload = () => resolve(String(reader.result));
              reader.readAsDataURL(blob);
            }),
        )
        .then((url) => {
          if (alive && url) setSources((s) => ({ ...s, [id]: url }));
        })
        .catch(() => {});
    }
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- la clé résume les images à charger
  }, [key]);
  return sources;
}

/** Un compte qui n'envoie que du texte : ce qui changerait est dit avant l'envoi, jamais après. */
export function TextOnlyNotice({ losses, onPreview }: { losses: string[]; onPreview: () => void }) {
  return (
    <div className="composer-alert composer-text-only" role="note">
      <p>
        <strong>Ce compte n&apos;envoie que du texte.</strong>{" "}
        {losses.length ? "À l'envoi :" : "Ton message n'a pas de mise en forme : rien ne change."}
      </p>
      {losses.length > 0 && (
        <ul>
          {losses.map((l) => (
            <li key={l}>{l}</li>
          ))}
        </ul>
      )}
      <button type="button" className="btn small" onClick={onPreview}>
        Voir l&apos;aperçu en texte seul
      </button>
    </div>
  );
}
