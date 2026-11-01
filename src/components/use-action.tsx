"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * État commun des petites actions d'un écran (enregistrer, cocher,
 * supprimer…) : occupé, erreur, confirmation, puis rafraîchissement des
 * données serveur. `run` renvoie true si l'action a réussi (pour vider un formulaire).
 */
export function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const run = async (work: () => Promise<unknown>, success = ""): Promise<boolean> => {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await work();
      setNotice(success);
      router.refresh();
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(false);
    }
  };

  return { busy, error, notice, run, setError, setNotice };
}

/** Message d'erreur (role=alert) ou de confirmation (role=status) d'une action. */
export function Feedback({ error, notice }: { error: string; notice?: string }) {
  return (
    <>
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
      {notice && (
        <p role="status" className="alert">
          {notice}
        </p>
      )}
    </>
  );
}
