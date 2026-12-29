"use client";

import Link from "@/components/link";
import { cadenceLabel, type Touch } from "@/domains/crm/touch-rules";
import { formatDay } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./map.module.css";
import { CadenceField } from "./touch-card";

/**
 * « Ma carte » : le rappel d'une personne, réglé depuis sa bulle. C'est le rappel de « Relations à entretenir » (même
 * action, mêmes droits) : passé ce délai sans nouvelles, SYLAS prévient une fois, par une notification. La durée se
 * choisit pour chaque personne ; rien ne lui est jamais envoyé.
 */
export type TouchBrief = Pick<Touch, "days" | "resetOn" | "reason" | "state" | "dueOn">;

const PATH = "/api/contacts/relations";
const STATE: Record<Touch["state"], string> = {
  due: "délai dépassé",
  waiting: "à jour",
  snoozed: "reporté",
  paused: "suspendu",
};

export function NodeReminder({ personId, name, touch }: { personId: string; name: string; touch: TouchBrief | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className={styles.reminder}>
      <p className="tiny">
        <strong>Rappel</strong> :{" "}
        {touch
          ? `${cadenceLabel(touch.days)}, ${STATE[touch.state]}${touch.dueOn && touch.state !== "due" ? ` (prochaine échéance le ${formatDay(touch.dueOn)})` : ""}.`
          : "aucun. SYLAS ne te prévient pas si vous vous perdez de vue."}
      </p>
      <form
        className={styles.cadence}
        aria-label={`Rappel pour ${name}`}
        onSubmit={submitHandler((data) =>
          run(
            () =>
              api(PATH, {
                body: {
                  action: "activate",
                  personId,
                  days: Number(data.get("days")),
                  // Changer la durée ne touche ni à ce qui remet le compteur à zéro, ni au motif.
                  ...(touch ? { resetOn: touch.resetOn, reason: touch.reason ?? "" } : {}),
                },
              }),
            touch ? "Durée enregistrée." : "Rappel activé : tu seras prévenu par une notification.",
          ),
        )}
      >
        <CadenceField key={touch?.days ?? 0} days={touch?.days ?? 90} label="Me prévenir sans nouvelles" />
        <button type="submit" className="btn small primary" disabled={busy}>
          {touch ? "Changer" : "Activer"}
          <span className="sr"> le rappel pour {name}</span>
        </button>
      </form>
      {touch && (
        <div className="cluster">
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api(PATH, { body: { action: "disable", personId } }), "Rappel désactivé.")}
          >
            Désactiver<span className="sr"> le rappel pour {name}</span>
          </button>
          <Link className="btn small" href={`/contacts/${personId}?onglet=relation`}>
            Plus de réglages<span className="sr"> pour {name}</span>
          </Link>
        </div>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
