"use client";

import { formatSlot } from "@/domains/health/format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Créneaux de prise du jour. Sans détail (cockpit, page des prises sans
 * reconfirmation) : l'heure, un nombre, et « C'est pris » pour tout le
 * créneau — jamais un nom. Avec détail (zone santé) : chaque traitement, pris
 * ou sauté un par un.
 */
export type SlotView = {
  time: string;
  at: string;
  pending: number;
  total: number;
  entries?: { treatmentId: string; name: string; dose: string; status: "taken" | "skipped" | null }[];
};

const STATUS_LABEL = { taken: "pris", skipped: "sauté" } as const;

export function SlotList({ date, slots, now }: { date: string; slots: SlotView[]; now: string }) {
  const { busy, error, notice, run } = useAction();
  const confirm = (time: string) =>
    run(
      async () => {
        const { recorded } = await api<{ recorded: number }>("/api/medical/slots", { body: { date, time } });
        return recorded;
      },
      `Prises de ${formatSlot(time)} notées.`,
    );
  const mark = (treatmentId: string, slotAt: string, status: "taken" | "skipped") =>
    run(() => api("/api/medical/intakes", { body: { treatmentId, slotAt, status } }));
  return (
    <div className="stack">
      <Feedback error={error} notice={notice} />
      <ul className="list">
        {slots.map((slot) => {
          const late = slot.pending > 0 && slot.at <= now;
          return (
            <li key={slot.time} className="stack" style={{ gap: 6 }}>
              <div className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                <span>
                  <span className="mono">{formatSlot(slot.time)}</span>
                  <span className="tiny soft">
                    {" · "}
                    {slot.pending === 0 ? "tout est noté" : `${slot.pending} à prendre sur ${slot.total}`}
                    {late && " · en retard"}
                  </span>
                </span>
                {slot.pending > 0 && (
                  <button type="button" className="btn small" disabled={busy} onClick={() => void confirm(slot.time)}>
                    C&apos;est pris<span className="sr"> : prises de {formatSlot(slot.time)}</span>
                  </button>
                )}
              </div>
              {slot.entries && (
                <ul className="list" style={{ gap: 4, paddingLeft: 12 }}>
                  {slot.entries.map((e) => (
                    <li key={e.treatmentId} className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                      <span>
                        {e.name} <span className="tiny muted">· {e.dose}</span>
                        {e.status && <span className="mono tiny acc"> · {STATUS_LABEL[e.status]}</span>}
                      </span>
                      <span className="cluster">
                        {e.status !== "taken" && (
                          <button
                            type="button"
                            className="btn small"
                            disabled={busy}
                            onClick={() => void mark(e.treatmentId, slot.at, "taken")}
                          >
                            Pris<span className="sr"> : {e.name}</span>
                          </button>
                        )}
                        {e.status !== "skipped" && (
                          <button
                            type="button"
                            className="btn small"
                            disabled={busy}
                            onClick={() => void mark(e.treatmentId, slot.at, "skipped")}
                          >
                            Sauté<span className="sr"> : {e.name}</span>
                          </button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/** Prise « au besoin » (traitement sans heure fixe) : notée maintenant. */
export function AsNeededButton({ treatmentId, name }: { treatmentId: string; name: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api("/api/medical/intakes", { body: { treatmentId, status: "taken" } }), "Prise notée.")}
      >
        Prise maintenant<span className="sr"> : {name}</span>
      </button>
      <Feedback error={error} notice={notice} />
    </span>
  );
}
