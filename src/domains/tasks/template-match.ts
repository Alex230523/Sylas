import { foldText } from "./quick-add";

/**
 * Un modèle de préparation/suivi s'applique-t-il à un événement de l'agenda ?
 *
 * - un mot-clé (au moins un) doit apparaître dans le titre, sans tenir compte
 *   des accents ni des majuscules, en mot entier (« match » ne prend pas
 *   « matchmaking ») ;
 * - si le modèle exige un contexte, l'événement doit l'avoir ;
 * - un événement annulé ne reçoit jamais de tâches.
 *
 * Fonction pure, testée dans tests/unit/tasks.test.ts.
 */
export type TemplateRule = { keywords: string[]; contextId: string | null; enabled: boolean };
export type EventFacts = { title: string; contextId: string | null; cancelled?: boolean };

export function templateMatches(rule: TemplateRule, event: EventFacts): boolean {
  if (!rule.enabled || event.cancelled) return false;
  if (rule.contextId && rule.contextId !== event.contextId) return false;
  if (!rule.keywords.length) return Boolean(rule.contextId);
  const title = ` ${foldText(event.title).replace(/[^a-z0-9]+/g, " ")} `;
  return rule.keywords.some((keyword) => {
    const k = foldText(keyword)
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
    return k.length > 0 && title.includes(` ${k} `);
  });
}
