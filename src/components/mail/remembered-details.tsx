"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * Une section repliable du menu des Mails (V7 M5) qui se souvient d'être ouverte ou fermée, dans ce navigateur.
 * Le serveur rend la valeur par défaut ; le choix mémorisé s'applique ensuite. Un navigateur qui refuse le
 * stockage garde simplement la valeur par défaut.
 */
export function RememberedDetails({
  id,
  summary,
  defaultOpen = false,
  children,
  className,
}: {
  id: string;
  summary: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}) {
  const ref = useRef<HTMLDetailsElement>(null);
  const key = `sylas.mails.menu.${id}`;
  useEffect(() => {
    try {
      const saved = window.localStorage.getItem(key);
      if (saved !== null && ref.current) ref.current.open = saved === "1";
    } catch {
      // Stockage refusé : la valeur par défaut suffit.
    }
  }, [key]);
  return (
    <details
      ref={ref}
      className={className}
      open={defaultOpen}
      onToggle={(event) => {
        try {
          window.localStorage.setItem(key, event.currentTarget.open ? "1" : "0");
        } catch {
          // idem
        }
      }}
    >
      <summary>{summary}</summary>
      {children}
    </details>
  );
}
