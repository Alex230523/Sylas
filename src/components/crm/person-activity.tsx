import Link from "@/components/link";
import type { ActivityFact, ActivityKind } from "@/domains/crm/activity";
import { formatDateTime, formatDayLong } from "../format";
import { localDate } from "@/lib/time";
import { RemoveEncounterButton } from "./encounter-dialog";

/**
 * La chronologie d'une personne (Communication V7, C6), rendue côté serveur : un fait par ligne, avec pictogramme,
 * action, date du fait (et de saisie si elle diffère), motif, contexte et accès à la source.
 */
const ICONS: Record<ActivityKind, string> = {
  mail: "✉",
  message: "💬",
  call: "☎",
  meeting: "◷",
  encounter: "◉",
  note: "✎",
  change: "≡",
  task: "☐",
  document: "▤",
};

export function factDate(f: Pick<ActivityFact, "at" | "approximate">): string {
  return f.approximate ? `vers le ${formatDayLong(localDate(f.at))}` : formatDateTime(f.at);
}

export function ActivityList({
  facts,
  contextLabel,
  personId,
}: {
  facts: ActivityFact[];
  contextLabel: (id: string | null) => string | null;
  /** Donné : une rencontre notée à la main peut être retirée de la fiche. */
  personId?: string;
}) {
  return (
    <ol className="activity-list" aria-label="Activité, du plus récent au plus ancien">
      {facts.map((f) => {
        const context = contextLabel(f.contextId);
        return (
          <li key={f.key} className="activity-row" data-kind={f.kind}>
            <span className="activity-icon" aria-hidden="true">
              {ICONS[f.kind]}
            </span>
            <div className="activity-main">
              <p className="activity-line">
                <strong>{f.action}</strong>
                {f.detail && <span className="truncate"> · {f.detail}</span>}
              </p>
              <p className="tiny muted">
                <time dateTime={f.at.toISOString()}>{factDate(f)}</time>
                {f.recordedAt && <> · noté le {formatDateTime(f.recordedAt)}</>}
                {f.place && <> · {f.place}</>}
                {context && <> · {context}</>} ·{" "}
                {f.href ? (
                  <Link href={f.href}>
                    {f.source}
                    <span className="sr"> : ouvrir la source de « {f.action} »</span>
                  </Link>
                ) : (
                  f.source
                )}
              </p>
            </div>
            {personId && f.encounterId && (
              <RemoveEncounterButton encounterId={f.encounterId} personId={personId} label={`${f.action}, ${factDate(f)}`} />
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** « Dernière rencontre confirmée » mise en avant, et « Dernier échange » à côté, chacun avec sa date et sa source. */
export function EncounterHighlights({
  lastEncounter,
  lastExchange,
}: {
  lastEncounter: ActivityFact | null;
  lastExchange: ActivityFact | null;
}) {
  return (
    <div className="activity-highlights">
      <section className="activity-highlight" aria-labelledby="derniere-rencontre">
        <h3 id="derniere-rencontre" className="lbl tiny">
          Dernière rencontre confirmée
        </h3>
        {lastEncounter ? (
          <p>
            <strong>{factDate(lastEncounter)}</strong>
            {lastEncounter.place && <> · {lastEncounter.place}</>}
            {lastEncounter.detail && <> · {lastEncounter.detail}</>}
            <br />
            <span className="tiny muted">
              {lastEncounter.href ? <Link href={lastEncounter.href}>Voir la preuve ({lastEncounter.source})</Link> : lastEncounter.source}
            </span>
          </p>
        ) : (
          <p className="muted">Aucune rencontre confirmée</p>
        )}
      </section>
      <section className="activity-highlight" aria-labelledby="dernier-echange">
        <h3 id="dernier-echange" className="lbl tiny">
          Dernier échange
        </h3>
        {lastExchange ? (
          <p>
            <strong>{factDate(lastExchange)}</strong> · {lastExchange.action}
            <br />
            <span className="tiny muted">
              {lastExchange.href ? <Link href={lastExchange.href}>{lastExchange.source}</Link> : lastExchange.source}
            </span>
          </p>
        ) : (
          <p className="muted">Aucun échange connu</p>
        )}
      </section>
    </div>
  );
}
