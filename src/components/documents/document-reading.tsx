"use client";

import Link from "@/components/link";
import { formatDay } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

export type ReadingView = {
  summary: string;
  facts: { label: string; value: string }[];
  suggestedDocumentDate: string | null;
  suggestedExpiresOn: string | null;
  readAt: string;
} | null;

/**
 * Ce que SYLAS a lu dans un document (zone « Déposer ») : le résumé, les
 * faits, et les dates lues, qu'Alex applique d'un clic (rien n'est changé
 * sans lui). « Faire lire » envoie le texte du PDF, masqué, à Claude.
 */
export function DocumentReading({
  id,
  reading,
  documentDate,
  expiresOn,
  readable,
  status,
}: {
  id: string;
  reading: ReadingView;
  documentDate: string | null;
  expiresOn: string | null;
  /** Faux pour les papiers d'identité et la santé : jamais lus par Claude. */
  readable: boolean;
  status: "done" | "unreadable" | "failed" | null;
}) {
  const { busy, error, notice, run } = useAction();
  const read = () =>
    run(async () => {
      const result = await api<{ status: string; reason?: string; proposals?: number }>(`/api/documents/${id}/lire`, { body: {} });
      if (result.status !== "done") throw new Error(`Pas lu : ${result.reason ?? "document illisible"}.`);
    }, "Document lu. Les tâches éventuelles t'attendent dans « À valider ».");
  const apply = (patch: Record<string, string>, label: string) =>
    run(() => api(`/api/documents/${id}`, { method: "PATCH", body: patch }), `${label} appliquée.`);

  if (!readable) return <p className="tiny soft">Les papiers d&apos;identité et les documents de santé ne sont jamais envoyés à Claude.</p>;
  return (
    <div className="stack" style={{ gap: 12 }}>
      {reading ? (
        <>
          <p>{reading.summary}</p>
          {reading.facts.length > 0 && (
            <dl className="facts">
              {reading.facts.map((f, i) => (
                <div key={i} style={{ display: "contents" }}>
                  <dt>{f.label}</dt>
                  <dd>{f.value}</dd>
                </div>
              ))}
            </dl>
          )}
          {reading.suggestedDocumentDate && reading.suggestedDocumentDate !== documentDate && (
            <p className="cluster">
              <span className="soft">Date lue : {formatDay(reading.suggestedDocumentDate)}</span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => void apply({ documentDate: reading.suggestedDocumentDate! }, "Date du document")}
              >
                Appliquer<span className="sr"> la date du document</span>
              </button>
            </p>
          )}
          {reading.suggestedExpiresOn && reading.suggestedExpiresOn !== expiresOn && (
            <p className="cluster">
              <span className="soft">Échéance lue : {formatDay(reading.suggestedExpiresOn)}</span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => void apply({ expiresOn: reading.suggestedExpiresOn! }, "Échéance")}
              >
                Appliquer<span className="sr"> l&apos;échéance (rappel avant la date)</span>
              </button>
            </p>
          )}
          <p className="tiny muted">
            Lu par Claude le {formatDay(reading.readAt.slice(0, 10))}. L&apos;assistant s&apos;en sert pour te répondre ; demande-lui le
            document et il te donne le lien. <Link href="/assistant">Assistant</Link>
          </p>
        </>
      ) : (
        <p className="tiny soft">
          {status === "unreadable"
            ? "SYLAS n'a pas trouvé de texte à lire (une photo ou un scan) : il n'est pas envoyé à Claude."
            : "Pas encore lu. Claude reçoit le texte du PDF, numéros sensibles masqués, et sans aucun outil."}
        </p>
      )}
      <div>
        <button type="button" className="btn" disabled={busy} onClick={() => void read()}>
          {busy ? "Claude lit…" : reading ? "Relire" : "Faire lire par Claude"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
