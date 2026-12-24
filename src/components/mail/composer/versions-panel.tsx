"use client";

import { useEffect, useState } from "react";
import { renderText, type ComposeDoc } from "@/domains/mail/compose-doc";
import { compareVersions, type DiffItem, type VersionContent } from "@/domains/mail/compose-diff";
import { Dialog } from "../../dialog";
import { api } from "../../use-api";

/**
 * « Versions » d'un brouillon (Communication V7, 11.4) : l'heure, l'origine (manuelle, IA, restauration, autre fenêtre,
 * texte d'origine) et la nature de chaque version ; en choisir une pour la voir ou la restaurer, deux pour les
 * comparer (ajouts, suppressions, déplacements, mise en forme, destinations). Restaurer reprend le texte et l'objet
 * seulement, en une nouvelle version ; destinataires, compte, pièces et signature ne changent pas, rien n'est envoyé.
 */
type Summary = {
  id: string;
  origin: "manual" | "ai" | "restore" | "conflict" | "original";
  nature: string;
  createdAt: string;
  updatedAt: string;
};
type Full = Summary & VersionContent;
export type Restored = { revision: number; subject: string; document: ComposeDoc; warnings: string[] };

const ORIGIN: Record<Summary["origin"], string> = {
  manual: "Manuel",
  ai: "IA",
  restore: "Restauration",
  conflict: "Autre fenêtre",
  original: "Texte d'origine",
};
const KIND: Record<DiffItem["kind"], string> = {
  added: "Ajout",
  removed: "Suppression",
  moved: "Déplacement",
  text: "Texte",
  format: "Mise en forme",
  destination: "Destination",
  subject: "Objet",
  signature: "Signature",
};
const when = (iso: string) =>
  new Intl.DateTimeFormat("fr-BE", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Europe/Brussels",
  }).format(new Date(iso));

export function VersionsPanel({
  open,
  onClose,
  draftId,
  revision,
  onRestored,
}: {
  open: boolean;
  onClose: () => void;
  draftId: string | null;
  /** La révision affichée dans la fenêtre : une restauration partie d'une révision dépassée est refusée. */
  revision: () => number;
  onRestored: (result: Restored) => void;
}) {
  const [versions, setVersions] = useState<Summary[]>([]);
  const [chosen, setChosen] = useState<string[]>([]);
  const [shown, setShown] = useState<Full | null>(null);
  const [diff, setDiff] = useState<{ from: Full; to: Full; items: DiffItem[] } | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    if (!open || !draftId) return;
    let alive = true;
    api<{ versions: Summary[] }>(`/api/mails/redaction/${draftId}/versions`)
      .then((r) => {
        if (!alive) return;
        setVersions(r.versions);
        setChosen([]);
        setShown(null);
        setDiff(null);
        setMessage("");
      })
      .catch((e: Error) => alive && setMessage(e.message));
    return () => {
      alive = false;
    };
  }, [open, draftId]);

  const load = (id: string) => api<{ version: Full }>(`/api/mails/redaction/${draftId}/versions/${id}`).then((r) => r.version);
  const toggle = (id: string) => setChosen((list) => (list.includes(id) ? list.filter((x) => x !== id) : [...list.slice(-1), id]));

  const compare = async () => {
    const [a, b] = await Promise.all(chosen.map(load));
    // Toujours de la plus ancienne à la plus récente.
    const [from, to] = new Date(a!.updatedAt) <= new Date(b!.updatedAt) ? [a!, b!] : [b!, a!];
    setShown(null);
    setDiff({ from, to, items: compareVersions(from, to) });
  };
  const restore = async (id: string) => {
    setMessage("");
    try {
      const result = await api<Restored>(`/api/mails/redaction/${draftId}/versions/${id}/restaurer`, { body: { revision: revision() } });
      onRestored(result);
      onClose();
    } catch (e) {
      setMessage((e as Error).message);
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Versions du brouillon"
      subtitle="Le texte et l'objet seulement : ni destinataires, ni pièces jointes."
    >
      {versions.length === 0 ? (
        <p className="tiny muted">Aucune version pour l&apos;instant : elles se gardent à chaque enregistrement.</p>
      ) : (
        <ul className="versions-list" aria-label="Versions">
          {versions.map((v) => (
            <li key={v.id}>
              <label className="cluster">
                <input type="checkbox" checked={chosen.includes(v.id)} onChange={() => toggle(v.id)} />
                <span>
                  <strong>{when(v.updatedAt)}</strong> · <span className="chip">{ORIGIN[v.origin]}</span> · {v.nature}
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      <div className="cluster">
        <button
          type="button"
          className="btn small"
          disabled={chosen.length !== 1}
          onClick={() => {
            setDiff(null);
            void load(chosen[0]!).then(setShown);
          }}
        >
          Voir cette version
        </button>
        <button type="button" className="btn small" disabled={chosen.length !== 2} onClick={() => void compare()}>
          Comparer les deux
        </button>
        <button type="button" className="btn small primary" disabled={chosen.length !== 1} onClick={() => void restore(chosen[0]!)}>
          Restaurer cette version
        </button>
      </div>
      {message && (
        <p className="tiny link-error" role="alert">
          {message}
        </p>
      )}
      {shown && (
        <section aria-label={`Version du ${when(shown.updatedAt)}`}>
          <p className="tiny">
            Objet : <strong>{shown.subject || "(sans objet)"}</strong>
          </p>
          <pre className="compose-preview-text">
            {renderText(shown.document, {
              signature: shown.signatureBody === null ? null : { body: shown.signatureBody, runs: shown.signatureRuns },
            })}
          </pre>
        </section>
      )}
      {diff && (
        <section>
          <h3 className="tiny">
            Du {when(diff.from.updatedAt)} au {when(diff.to.updatedAt)}
          </h3>
          {diff.items.length === 0 ? (
            <p className="tiny muted">Aucune différence de texte.</p>
          ) : (
            <ul className="versions-diff" aria-label={`Différences du ${when(diff.from.updatedAt)} au ${when(diff.to.updatedAt)}`}>
              {diff.items.map((d, i) => (
                <li key={i} data-kind={d.kind}>
                  <span className="chip">{KIND[d.kind]}</span> {d.label}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
    </Dialog>
  );
}
