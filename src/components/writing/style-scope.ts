"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { api } from "../use-api";

/**
 * Pour qui on écrit (projet, destinataires) : l'assistant ne propose que les profils « Mon style » de ce contexte. Sans
 * fournisseur (une réponse dans Messages, une note), les profils hors projet, sans suggestion.
 */
export type StyleScope = { contextId: string | null; addresses: string[] };
const Scope = createContext<StyleScope>({ contextId: null, addresses: [] });
export const WritingScope = Scope.Provider;

export type StyleOption = { id: string; label: string; summary: string };

export function useStyleOptions(): { styles: StyleOption[]; suggested: string | null } {
  const scope = useContext(Scope);
  const [found, setFound] = useState<{ styles: StyleOption[]; suggested: string | null }>({ styles: [], suggested: null });
  const params = new URLSearchParams(scope.contextId ? { projet: scope.contextId } : {});
  for (const a of scope.addresses.slice(0, 50)) params.append("a", a);
  const query = params.toString();
  useEffect(() => {
    let alive = true;
    // Sans profil ou hors ligne, l'assistant garde simplement ses autres outils.
    api<typeof found>(`/api/redaction/style?${query}`)
      .then((r) => alive && setFound(r))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [query]);
  return found;
}
