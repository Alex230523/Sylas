"use client";

import { useRouter } from "next/navigation";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Décaler » une séance prévue (refonte du 30/12/2026) : un bouton par jour proposé. La séance et son
 * rendez-vous passent à ce jour, à la même heure. Rien ne bouge sans ce clic.
 */
export function ShiftButtons({
  id,
  name,
  days,
  closeAfter = false,
}: {
  id: string;
  name: string;
  days: { date: string; label: string }[];
  /** Dans la fenêtre d'une séance : revenir à la liste une fois la séance décalée. */
  closeAfter?: boolean;
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  if (days.length === 0) return null;
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="cluster">
        {days.map((d) => (
          <button
            key={d.date}
            type="button"
            className="btn small"
            disabled={busy}
            aria-label={`Décaler à ${d.label} : ${name}`}
            onClick={async () => {
              const ok = await run(
                () => api(`/api/sport/prevues/${id}/decaler`, { body: { date: d.date } }),
                `Séance décalée à ${d.label}.`,
              );
              if (ok && closeAfter) router.back();
            }}
          >
            Décaler à {d.label}
          </button>
        ))}
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
