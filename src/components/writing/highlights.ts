"use client";

import type { Category } from "@/domains/writing/checks";

/**
 * Les soulignements de l'assistant de rédaction, posés avec l'API CSS Custom Highlight : ils ne touchent pas au
 * DOM du texte (donc ni à la sélection, ni à l'historique d'annulation, ni à ce qui sera envoyé). Plusieurs
 * éditeurs peuvent être ouverts à la fois : chacun dépose ses plages sous son identifiant, et chaque surlignage est
 * l'union de toutes. Sans l'API (navigateur ancien), rien n'est souligné, mais le compteur et la liste restent.
 */
export type HighlightName = Category | "target" | "focus";

type Registry = Map<string, Map<HighlightName, Range[]>>;
const registry: Registry = new Map();

type HighlightCtor = new (...ranges: Range[]) => unknown;
const api = () => {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return null;
  const Ctor = (globalThis as unknown as { Highlight?: HighlightCtor }).Highlight;
  return Ctor ? { map: (CSS as unknown as { highlights: Map<string, unknown> }).highlights, Ctor } : null;
};

export const highlightsSupported = () => api() !== null;

function refresh(name: HighlightName) {
  const h = api();
  if (!h) return;
  const ranges = [...registry.values()].flatMap((m) => m.get(name) ?? []);
  if (ranges.length) h.map.set(`sylas-${name}`, new h.Ctor(...ranges));
  else h.map.delete(`sylas-${name}`);
}

/** Remplace les plages d'un éditeur pour un surlignage. */
export function setHighlight(owner: string, name: HighlightName, ranges: Range[]) {
  let mine = registry.get(owner);
  if (!mine) registry.set(owner, (mine = new Map()));
  mine.set(name, ranges);
  refresh(name);
}

/** Retire tout ce qu'un éditeur avait posé (fermeture de la fenêtre). */
export function clearHighlights(owner: string) {
  const mine = registry.get(owner);
  if (!mine) return;
  registry.delete(owner);
  for (const name of mine.keys()) refresh(name);
}
