"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";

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
  const [leavingTo, setLeavingTo] = useState<string | null>(null);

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

  /**
   * Quitter SYLAS vers une adresse rendue par le serveur (page d'autorisation
   * de Google, Microsoft, Strava…). Surtout PAS de `router.refresh()` ici :
   * le routeur réécrit l'historique (`history.replaceState`) en fin de
   * rafraîchissement, et Safari annule alors la navigation commencée — la
   * page se redessinait sans jamais partir chez le fournisseur.
   */
  const leave = async (work: () => Promise<string>): Promise<void> => {
    setBusy(true);
    setError("");
    setNotice("");
    setLeavingTo(null);
    try {
      const target = new URL(await work());
      if (target.protocol !== "https:") throw new Error("Adresse d'autorisation inattendue : le branchement est annulé.");
      setLeavingTo(target.href);
      window.location.assign(target.href);
    } catch (e) {
      setError((e as Error).message || "Le branchement n'a pas pu commencer.");
      setBusy(false);
    }
  };

  // Retour par « Précédent » depuis la page du fournisseur : la page revient du cache du navigateur, encore « occupée ».
  useEffect(() => {
    const restored = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      setBusy(false);
      setLeavingTo(null);
    };
    window.addEventListener("pageshow", restored);
    return () => window.removeEventListener("pageshow", restored);
  }, []);

  return { busy, error, notice, run, leave, leavingTo, setError, setNotice };
}

/**
 * Le bouton de secours d'une redirection : si le navigateur n'est pas parti
 * au bout de quelques secondes, un lien ordinaire vers la même adresse.
 */
export function LeaveFallback({ url, provider }: { url: string | null; provider: string }) {
  const [shown, setShown] = useState<string | null>(null);
  useEffect(() => {
    if (!url) return;
    const timer = window.setTimeout(() => setShown(url), 2500);
    return () => window.clearTimeout(timer);
  }, [url]);
  if (!url || shown !== url) return null;
  return (
    <p className="alert" data-tone="warning" role="status">
      La page de {provider} ne s&apos;ouvre pas ?{" "}
      <a className="btn small" href={url} rel="noreferrer">
        Ouvrir la page de {provider}
      </a>
    </p>
  );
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
