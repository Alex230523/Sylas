"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";

/**
 * Le champ de l'annuaire (C3) : « Rechercher ou poser une question ». Des mots filtrent l'annuaire tout de suite ;
 * une question (« Qui ai-je croisé à Bruxelles le mois dernier ? ») part, par Entrée ou « Poser la question », vers la
 * recherche élaborée, qui répond par un résultat court et les fiches concernées. Rien n'est modifié ni envoyé.
 */
const QUESTION = /^\s*(?:qui|quels?|quelles?|combien|où|ou|quand|est-ce|y a-t-il)\b|\?\s*$/i;

export function DirectorySearch({ initial, keep }: { initial: string; keep: [string, string][] }) {
  const router = useRouter();
  const [value, setValue] = useState(initial);
  const ask = () => router.push(`/recherche?q=${encodeURIComponent(value.trim())}`);
  return (
    <form
      className="cluster directory-search"
      action="/contacts"
      method="get"
      role="search"
      onSubmit={(e) => {
        // Une question, ou un texte trop long pour un filtre de l'annuaire, part vers la recherche élaborée.
        if (QUESTION.test(value) || value.trim().length > 100) {
          e.preventDefault();
          ask();
        }
      }}
    >
      {keep.map(([k, v]) => (
        <input key={k} type="hidden" name={k} value={v} />
      ))}
      <label className="field grow">
        <span>Rechercher ou poser une question</span>
        <input className="input" type="search" name="q" value={value} onChange={(e) => setValue(e.target.value)} maxLength={300} />
      </label>
      <button type="submit" className="btn">
        Rechercher
      </button>
      <button type="button" className="btn" disabled={!value.trim()} onClick={ask}>
        Poser la question
      </button>
    </form>
  );
}
