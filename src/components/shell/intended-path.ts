"use client";

import { usePathname } from "next/navigation";
import { useEffect, useSyncExternalStore } from "react";

/**
 * La page que le menu montre comme courante : celle qu'on vient de cliquer, tout de suite, sans attendre que le
 * serveur ait rendu la page (audit de vitesse du 25/12/2026 : le repère ne bougeait qu'à l'arrivée de la page, et
 * le clic semblait sans effet entre-temps).
 *
 * Seuls les liens du menu comptent (`MENUS`) : ce sont toujours de vrais changements de page. L'intention ne vaut
 * que depuis la page où le clic a eu lieu, et s'efface seule au bout de `GIVE_UP_MS` si la page n'arrive pas.
 */
const MENUS = "aside.side a[href], nav.tabbar a[href], nav.module-tabs a[href]";
const GIVE_UP_MS = 8_000;

export type Intent = { from: string; to: string };

/** Le chemin visé par un clic de menu, ou null si ce clic n'est pas un changement de page ordinaire. */
export function intendedTarget(
  click: { button: number; metaKey: boolean; ctrlKey: boolean; shiftKey: boolean; altKey: boolean },
  link: { href: string; target: string; download: boolean },
  origin: string,
  current: string,
): string | null {
  if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return null;
  if (link.download || (link.target && link.target !== "_self")) return null;
  let url: URL;
  try {
    url = new URL(link.href, origin);
  } catch {
    return null;
  }
  if (url.origin !== origin || url.pathname === current) return null;
  return url.pathname;
}

/** Le chemin à montrer : l'intention si elle part bien de la page affichée, sinon la page affichée. */
export const shownPath = (pathname: string, intent: Intent | null): string => (intent && intent.from === pathname ? intent.to : pathname);

let intent: Intent | null = null;
const listeners = new Set<() => void>();
const publish = (next: Intent | null) => {
  intent = next;
  for (const listener of listeners) listener();
};
let timer: number | undefined;
let listening = false;

function listen() {
  if (listening) return;
  listening = true;
  document.addEventListener(
    "click",
    (event) => {
      const link = (event.target as Element | null)?.closest?.(MENUS) as HTMLAnchorElement | null;
      if (!link) return;
      const to = intendedTarget(
        event,
        { href: link.href, target: link.target, download: link.hasAttribute("download") },
        window.location.origin,
        window.location.pathname,
      );
      if (!to) return;
      publish({ from: window.location.pathname, to });
      window.clearTimeout(timer);
      // La page n'est pas arrivée (réseau coupé, erreur) : le repère revient sur la page affichée.
      timer = window.setTimeout(() => publish(null), GIVE_UP_MS);
    },
    true,
  );
  window.addEventListener("popstate", () => publish(null));
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

export function useIntendedPathname(): string {
  const pathname = usePathname();
  const current = useSyncExternalStore(
    subscribe,
    () => intent,
    () => null,
  );
  useEffect(listen, []);
  return shownPath(pathname, current);
}
