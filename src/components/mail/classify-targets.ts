import type { ClassifyTargets } from "./sender-tools";

/** Où « Classer… » peut ranger : les projets existants et actifs, puis les 22 catégories par famille. */
export function classifyTargets(
  projects: { id: string; label: string; archived_at: Date | null }[],
  sections: { id: string; label: string; categories: { id: string; label: string }[] }[],
): ClassifyTargets {
  const active = projects.filter((p) => !p.archived_at);
  return [
    ...(active.length
      ? [{ id: "projets", label: "Projets", options: active.map((p) => ({ value: `project:${p.id}`, label: p.label })) }]
      : []),
    ...sections.map((s) => ({
      id: s.id,
      label: s.label,
      options: s.categories.map((c) => ({ value: `category:${c.id}`, label: c.label })),
    })),
  ];
}
