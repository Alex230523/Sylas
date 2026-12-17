"use client";

import { confetti } from "../effects";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/** « Déjà pris » sur une envie d'Alex, ou la rendre (espace « Wishlist »). Alex ne le voit jamais. */
export function WishButton({ wishId, name, takenByMe }: { wishId: string; name: string; takenByMe: boolean }) {
  const { busy, error, notice, run } = useAction();
  const url = `/api/espaces/wishlist/${encodeURIComponent(wishId)}/pris`;
  return (
    <div className="stack" style={{ gap: 4 }}>
      {takenByMe ? (
        <div className="cluster">
          <span className="tiny mono">Tu l&apos;offres</span>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api(url, { method: "DELETE" }), "C'est rendu : les autres peuvent la prendre.")}
          >
            Je ne l&apos;offre plus<span className="sr"> : {name}</span>
          </button>
        </div>
      ) : (
        <div>
          <button
            type="button"
            className="btn small primary"
            disabled={busy}
            onClick={(event) => {
              const place = event.currentTarget.getBoundingClientRect();
              void run(() => api(url, { method: "POST" }), "C'est noté : les autres proches le voient, Alex non.").then(
                (ok) => ok && confetti(place, 14),
              );
            }}
          >
            Je l&apos;offre<span className="sr"> : {name}</span>
          </button>
        </div>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
