"use client";

import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";

/** Retirer un message de la liste ; le message lui-même ne change pas. */
export function RemoveSaved({ entryId, about }: { entryId: string; about: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api("/api/messages/enregistres", { body: { entryId, saved: false } }))}
      >
        Retirer<span className="sr"> {about}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}
