"use client";

import { useState } from "react";
import Link from "@/components/link";
import { formatDay } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

export type ReadingView = {
  summary: string;
  facts: { label: string; value: string }[];
  suggestedDocumentDate: string | null;
  suggestedExpiresOn: string | null;
  /** Rangement proposé : null quand Claude ne propose rien, ou que c'est déjà appliqué. */
  suggestedCategory: { id: string; label: string } | null;
  suggestedPlace: { contextId: string | null; contextLabel: string | null; folder: string | null } | null;
  people: ReadPerson[];
  readAt: string;
} | null;

export type ReadPerson = {
  name: string;
  organization: string;
  email: string;
  phone: string;
  role: string;
  /** La fiche déjà reliée, ou celle qui porte déjà cette adresse. */
  personId: string | null;
  linked: boolean;
};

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
  icloud = false,
}: {
  id: string;
  reading: ReadingView;
  documentDate: string | null;
  expiresOn: string | null;
  /** Faux pour les papiers d'identité et la santé : jamais lus par Claude. */
  readable: boolean;
  status: "done" | "unreadable" | "failed" | null;
  /** Un carnet iCloud modifiable existe : une fiche créée d'ici peut y aller. */
  icloud?: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const read = () =>
    run(async () => {
      const result = await api<{ status: string; reason?: string; proposals?: number }>(`/api/documents/${id}/lire`, { body: {} });
      if (result.status !== "done") throw new Error(`Pas lu : ${result.reason ?? "document illisible"}.`);
    }, "Document lu. Les tâches éventuelles t'attendent dans « À valider ».");
  // Décoché d'office : l'interlocuteur d'un contrat n'a pas forcément sa place dans le téléphone.
  const [toICloud, setToICloud] = useState(false);
  const addPerson = (index: number, name: string, known: boolean) => {
    const inICloud = !known && icloud && toICloud;
    return run(
      () => api(`/api/documents/${id}/personnes`, { body: { index, inICloud } }),
      known ? `Document relié à la fiche de ${name}.` : `Fiche de ${name} créée et reliée au document.`,
    );
  };
  const apply = (patch: Record<string, string | null>, message: string) =>
    run(() => api(`/api/documents/${id}`, { method: "PATCH", body: patch }), message);

  if (!readable)
    return (
      <p className="tiny soft">
        Ce document n&apos;est pas envoyé à Claude : la santé ne part jamais, et les papiers d&apos;identité seulement si tu l&apos;as
        choisi dans Réglages › Documents.
      </p>
    );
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
                onClick={() => void apply({ documentDate: reading.suggestedDocumentDate! }, "Date du document appliquée.")}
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
                onClick={() => void apply({ expiresOn: reading.suggestedExpiresOn! }, "Échéance appliquée.")}
              >
                Appliquer<span className="sr"> l&apos;échéance (rappel avant la date)</span>
              </button>
            </p>
          )}
          {reading.suggestedCategory && (
            <p className="cluster">
              <span className="soft">Catégorie lue : {reading.suggestedCategory.label}</span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => void apply({ category: reading.suggestedCategory!.id }, "Catégorie appliquée.")}
              >
                Appliquer<span className="sr"> la catégorie {reading.suggestedCategory.label}</span>
              </button>
            </p>
          )}
          {reading.suggestedPlace && (
            <p className="cluster" data-rangement-propose>
              <span className="soft">
                Rangement proposé : {[reading.suggestedPlace.contextLabel, reading.suggestedPlace.folder].filter(Boolean).join(" › ")}
              </span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() =>
                  void apply(
                    {
                      ...(reading.suggestedPlace!.contextId ? { contextId: reading.suggestedPlace!.contextId } : {}),
                      ...(reading.suggestedPlace!.folder ? { folder: reading.suggestedPlace!.folder } : {}),
                    },
                    "Document rangé.",
                  )
                }
              >
                Ranger ici
              </button>
            </p>
          )}
          {reading.people.length > 0 && (
            <div className="stack" style={{ gap: 6 }}>
              <h3 className="lbl">Personnes citées</h3>
              {icloud && reading.people.some((p) => p.name && !p.personId) && (
                <label className="toggle">
                  <input type="checkbox" checked={toICloud} onChange={(event) => setToICloud(event.target.checked)} />
                  <span>Créer aussi les fiches dans mes contacts iCloud (iPhone, Mac)</span>
                </label>
              )}
              <ul className="doc-people">
                {reading.people.map((p, i) => (
                  <li key={i}>
                    <span>
                      <strong>{p.name || p.organization}</strong>
                      <span className="tiny muted">
                        {[p.name ? p.organization : "", p.role, p.email, p.phone].filter(Boolean).map((v) => ` · ${v}`)}
                      </span>
                    </span>
                    {p.linked && p.personId ? (
                      <Link className="lnk" href={`/contacts/${p.personId}`}>
                        Voir la fiche
                      </Link>
                    ) : p.name ? (
                      <button
                        type="button"
                        className="btn small"
                        disabled={busy}
                        onClick={() => void addPerson(i, p.name, p.personId !== null)}
                      >
                        {p.personId ? "Relier à sa fiche" : "Ajouter aux contacts"}
                        <span className="sr"> : {p.name}</span>
                      </button>
                    ) : (
                      <span className="tiny muted">Pas de nom : rien à créer.</span>
                    )}
                  </li>
                ))}
              </ul>
            </div>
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
