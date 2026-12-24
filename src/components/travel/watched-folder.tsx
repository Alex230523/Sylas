"use client";

import { useState } from "react";
import type { Deposit, WatchStatus } from "@/domains/travel/pin-traveler-deposits";
import { localDate } from "@/lib/time";
import { formatDay, formatTime } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { PinTravelerImport } from "./pin-traveler-import";

/**
 * Dossier surveillé des voyages (atlas, lot 6) : ce que le Mac a déposé, et ce
 * qu'Alex en fait. Un dépôt n'a rien importé : il s'ouvre sur le même aperçu
 * qu'un import manuel, et c'est « Confirmer l'import » qui écrit. « Écarter »
 * n'écrit rien. La suspension fait refuser les dépôts suivants ; les fichiers
 * restent alors dans le dossier du Mac.
 */
const STATUS_LABELS: Record<Deposit["status"], string> = {
  pending: "à valider",
  applied: "importé",
  dismissed: "écarté",
  empty: "rien de nouveau",
};

// Jour et heure à Bruxelles, calculés de la même façon par le serveur et par le navigateur : avec le fuseau de
// la machine (`toLocaleTimeString`), le serveur et le navigateur n'écrivaient pas la même heure, et React
// signalait une erreur à l'ouverture de la page.
const time = (iso: string) => `${formatDay(localDate(new Date(iso)))} à ${formatTime(iso)}`;

export function WatchedFolder({ status, deposits }: { status: WatchStatus; deposits: Deposit[] }) {
  const action = useAction();
  const [open, setOpen] = useState<string | null>(null);

  const pause = (paused: boolean) =>
    action.run(
      () => api("/api/voyages/imports/surveillance", { method: "PUT", body: { paused } }),
      paused ? "Dossier surveillé suspendu : les dépôts du Mac sont refusés." : "Dossier surveillé repris.",
    );
  const dismiss = async (id: string) => {
    const done = await action.run(
      () => api(`/api/voyages/imports/depots/${id}`, { method: "DELETE" }),
      "Dépôt écarté : rien n'a été importé.",
    );
    if (done) setOpen(null);
  };

  return (
    <div className="stack">
      <p
        style={{ margin: 0 }}
        data-watch-state={status.paused ? "paused" : status.lastAttemptAt ? (status.lastAttemptOk ? "ok" : "error") : "never"}
      >
        {status.paused ? (
          <b>Suspendu.</b>
        ) : status.lastAttemptAt === null ? (
          <>Aucun dépôt reçu pour l&apos;instant.</>
        ) : status.lastAttemptOk ? (
          <>Dernier dépôt reçu le {time(status.lastAttemptAt)}.</>
        ) : (
          <>
            <b>Dernier dépôt refusé</b> le {time(status.lastAttemptAt)}
            {status.lastError ? ` : ${status.lastError}` : ""}.
            {status.lastSuccessAt ? ` Dernier dépôt accepté le ${time(status.lastSuccessAt)}.` : ""}
          </>
        )}
      </p>
      <Feedback error={action.error} notice={action.notice} code={action.errorCode} />
      {deposits.length > 0 && (
        <ul className="list" style={{ gap: 10 }} aria-label="Dépôts du dossier surveillé">
          {deposits.map((d) => (
            <li key={d.id} className="stack" style={{ gap: 6 }}>
              <div className="row" style={{ flexWrap: "wrap" }}>
                <span>
                  {d.files.join(", ")} <span className="tiny soft">· {STATUS_LABELS[d.status]}</span>
                </span>
                <span className="mono tiny">{time(d.receivedAt)}</span>
              </div>
              {d.status === "pending" && (
                <>
                  <p className="tiny soft" style={{ margin: 0 }}>
                    À la réception : {d.counts.created ?? 0} nouveau(x), {d.counts.matched ?? 0} rapproché(s), {d.counts.updated ?? 0} mis à
                    jour, {d.counts.tripsCreated ?? 0} voyage(s). Rien n&apos;est importé tant que tu n&apos;as pas confirmé.
                  </p>
                  {open === d.id ? (
                    <PinTravelerImport depositId={d.id} />
                  ) : (
                    <div className="row" style={{ justifyContent: "flex-start", gap: 8 }}>
                      <button type="button" className="btn small" disabled={action.busy} onClick={() => setOpen(d.id)}>
                        Relire et importer…<span className="sr"> {d.files.join(", ")}</span>
                      </button>
                      <button type="button" className="btn small" disabled={action.busy} onClick={() => void dismiss(d.id)}>
                        Écarter<span className="sr"> {d.files.join(", ")}</span>
                      </button>
                    </div>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}
      <div>
        <button type="button" className="btn small" disabled={action.busy} onClick={() => void pause(!status.paused)}>
          {status.paused ? "Reprendre le dossier surveillé" : "Suspendre le dossier surveillé"}
        </button>
      </div>
      <p className="tiny soft" style={{ margin: 0 }}>
        Sur le Mac, le service lit seulement iCloud Drive/SYLAS/Imports/PinTraveler/ et range ce qu&apos;il a envoyé dans « Traités » (ou «
        Erreurs »). L&apos;export depuis Pin Traveler reste ton geste. Installation : docs/runbooks/importer-pin-traveler.md.
      </p>
    </div>
  );
}
