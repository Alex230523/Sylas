"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "../use-api";

/** Bouton « Retirer » d'un appareil abonné (téléphone perdu, ancien ordinateur). */
export function PushDeviceRemove({ id, label }: { id: string; label: string }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const remove = async () => {
    if (!window.confirm(`Retirer « ${label} » ? Il ne recevra plus aucune notification.`)) return;
    setBusy(true);
    setError("");
    try {
      await api(`/api/push/${id}`, { method: "DELETE" });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button type="button" className="btn small danger" onClick={remove} disabled={busy} aria-label={`Retirer ${label}`}>
        Retirer
      </button>
      {error && (
        <span role="alert" className="tiny danger">
          {error}
        </span>
      )}
    </>
  );
}
