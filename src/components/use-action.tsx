"use client";

import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, useState, useTransition } from "react";
import { checkAuthorizeUrl, type AuthorizeProvider } from "@/lib/oauth-hosts";
import { ReconfirmIdentity } from "./auth/reconfirm";
import { ApiError } from "./use-api";

/**
 * Prévenir ce qui entoure un formulaire qu'une action a réussi : une fenêtre de saisie (add-menu.tsx) s'en sert
 * pour se fermer et afficher la confirmation à côté de son bouton. Absent partout ailleurs : rien ne change.
 */
export const ActionDone = createContext<((notice: string) => void) | null>(null);

/**
 * État commun des petites actions d'un écran (enregistrer, cocher,
 * supprimer…) : occupé, erreur, confirmation, puis rafraîchissement des
 * données serveur. `run` renvoie true si l'action a réussi (pour vider un formulaire).
 */
export function useAction() {
  const router = useRouter();
  const done = useContext(ActionDone);
  const [busy, setBusy] = useState(false);
  // Vrai tant que la page relue n'est pas affichée. Avant, le bouton redevenait actif dès l'écriture finie, alors
  // que l'écran ne montrait encore rien : un temps mort où l'on ne savait pas si le clic avait pris (audit de
  // vitesse du 25/12/2026). Le bouton reste maintenant « occupé » jusqu'à ce que le résultat soit à l'écran.
  const [refreshing, startRefresh] = useTransition();
  const [error, setError] = useState("");
  // Le code de l'erreur (RECENT_AUTH_REQUIRED…) : Feedback propose alors le geste qui débloque.
  const [errorCode, setErrorCode] = useState("");
  const [notice, setNotice] = useState("");
  const [leavingTo, setLeavingTo] = useState<string | null>(null);
  const fail = (e: unknown, fallback: string) => {
    setError((e as Error).message || fallback);
    setErrorCode(e instanceof ApiError ? e.code : "");
  };

  /**
   * `busy` reste vrai jusqu'à l'affichage de la page relue ; `writing` ne couvre que l'écriture (pour une case à
   * réponse immédiate, qu'on peut enchaîner sans attendre : use-instant.ts).
   * `refresh: false` : ne pas relire la page tout de suite (une fenêtre d'Aujourd'hui qui reste ouverte :
   * le routeur réécrirait l'adresse sans la fenêtre, plan unique 22) ; l'appelant relit plus tard.
   */
  const run = async (work: () => Promise<unknown>, success = "", options: { refresh?: boolean } = {}): Promise<boolean> => {
    setBusy(true);
    setError("");
    setErrorCode("");
    setNotice("");
    try {
      await work();
      setNotice(success);
      if (options.refresh !== false) startRefresh(() => router.refresh());
      done?.(success);
      return true;
    } catch (e) {
      fail(e, "L'opération a échoué : réessaie.");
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
  const leave = async (provider: AuthorizeProvider, work: () => Promise<unknown>): Promise<void> => {
    setBusy(true);
    setError("");
    setErrorCode("");
    setNotice("");
    setLeavingTo(null);
    try {
      // HTTPS, et chez CE fournisseur : sinon on ne quitte pas SYLAS (src/lib/oauth-hosts.ts).
      const target = checkAuthorizeUrl(await work(), provider);
      setLeavingTo(target);
      window.location.assign(target);
    } catch (e) {
      fail(e, "Le branchement n'a pas pu commencer : réessaie.");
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

  return { busy: busy || refreshing, writing: busy, error, errorCode, notice, run, leave, leavingTo, setError, setNotice };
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

/**
 * Message d'erreur (role=alert) ou de confirmation (role=status) d'une action.
 * Une connexion de plus de 30 minutes refusée (`code`) : le bouton qui la
 * renouvelle est là, sans changer de page ni perdre ce qui est saisi.
 */
export function Feedback({ error, notice, code }: { error: string; notice?: string; code?: string }) {
  return (
    <>
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
      {error && code === "RECENT_AUTH_REQUIRED" && <ReconfirmIdentity label="Reconfirmer mon identité" />}
      {notice && (
        <p role="status" className="alert">
          {notice}
        </p>
      )}
    </>
  );
}
