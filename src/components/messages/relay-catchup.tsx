"use client";

import { formatAgo } from "@/components/format";
import type { RelayCatchup } from "@/domains/messages/relay";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

// Les durées proposées (celles que `catchupInput` accepte) : écrites ici, car ce composant du navigateur ne peut
// pas lire une valeur du fichier du serveur sans embarquer son accès à la base.
const CATCHUP_HOURS = [24, 72] as const;
const LABEL: Record<number, string> = { 24: "les dernières 24 heures", 72: "les 3 derniers jours" };

/**
 * « Demander un rattrapage » (31/12/2026) : la relève du Mac relit les dernières heures. SYLAS ne va pas
 * chercher sur le Mac : la demande part au prochain passage de la relève (deux minutes au plus si le Mac est
 * allumé). `supported` faux : la relève installée est trop ancienne pour la comprendre.
 */
export function RelayCatchup({ catchup, supported }: { catchup: RelayCatchup | null; supported: boolean }) {
  const { busy, error, notice, run } = useAction();
  if (!supported)
    return (
      <p className="tiny soft">
        Demander un rattrapage : il faut la relève 2.4. Sur le Mac, lance <code>agent.py update</code> depuis le dossier de SYLAS.
      </p>
    );
  const waiting = catchup !== null && catchup.deliveredAt === null;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="cluster" style={{ alignItems: "center" }}>
        <span className="tiny">Il manque des messages ? Demander un rattrapage :</span>
        {CATCHUP_HOURS.map((hours) => (
          <button
            key={hours}
            type="button"
            className="btn small"
            disabled={busy}
            aria-label={`Demander un rattrapage : ${LABEL[hours]}`}
            onClick={() =>
              run(
                () => api("/api/messages/releve/rattrapage", { body: { hours } }),
                "Demande déposée : la relève du Mac la prendra à son prochain passage.",
              )
            }
          >
            {LABEL[hours]}
          </button>
        ))}
      </div>
      {catchup && (
        <p className="tiny soft" style={{ margin: 0 }}>
          {waiting
            ? `Demande de ${formatAgo(catchup.requestedAt)} (${LABEL[catchup.hours] ?? `${catchup.hours} h`}) : en attente du prochain passage de la relève.`
            : `Dernière demande (${LABEL[catchup.hours] ?? `${catchup.hours} h`}) : reçue par la relève ${formatAgo(catchup.deliveredAt)}. Rien n'est doublé : un message déjà là est reconnu.`}
        </p>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
