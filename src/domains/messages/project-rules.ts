import { foldText } from "../tasks/quick-add";

/**
 * Reconnaître un projet dans une conversation (Communication V7, MSG5, étape 15B), sans base ni IA. Un nom d'un seul mot
 * peut être un mot courant (« Prêt », « Volte ») : il ne compte qu'avec sa majuscule, ailleurs qu'en début de phrase.
 */
export const MENTIONS_NEEDED = 3;
/** Après un refus, un sujet doit vraiment revenir pour être proposé de nouveau. */
export const MENTIONS_AFTER_REFUSAL = 10;

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const whole = (text: string, flags = "gu") => new RegExp(`(?<![\\p{L}\\p{N}])${escaped(text)}(?![\\p{L}\\p{N}])`, flags);

export function mentionsProject(text: string, label: string): boolean {
  const name = label.trim();
  if (/\s/.test(name)) return whole(foldText(name)).test(foldText(text));
  if (name.length < 3 || !/^\p{Lu}/u.test(name)) return false;
  for (const match of text.matchAll(whole(name))) {
    const before = text.slice(0, match.index).trimEnd();
    // Début de phrase, de ligne ou de puce : la majuscule n'y prouve rien.
    if (before && !/[.!?…:;•\-–—>«"“(]$/u.test(before) && !/\n\s*$/.test(text.slice(0, match.index))) return true;
  }
  return false;
}

/** Le titre d'un groupe est court et choisi : le nom exact suffit, où qu'il soit. */
export const titleNames = (title: string, label: string) =>
  /\s/.test(label.trim()) ? mentionsProject(title, label) : whole(label.trim()).test(title);

export type ProjectFacts = {
  id: string;
  label: string;
  /** Rôles actuels de la personne d'une conversation directe dans ce projet ; `since` : quand SYLAS l'a appris. */
  roles: { label: string; since: Date }[];
  /** La fiche de cette personne est rangée dans ce projet. */
  filed: boolean;
  titled: boolean;
  /** Dates des messages qui nomment le projet. */
  mentions: Date[];
  refusedAt: Date | null;
};
export type ProjectProposal = { id: string; label: string; reasons: string[] };

/** Les projets à proposer, le mieux fondé d'abord, avec leurs motifs ; vide : rien d'assez sûr, ou déjà écarté. */
export function proposeProjects(facts: readonly ProjectFacts[], person: string | null): ProjectProposal[] {
  return facts
    .map((f) => {
      const fresh = (at: Date) => !f.refusedAt || at > f.refusedAt;
      const roles = f.roles.filter((r) => fresh(r.since));
      const mentions = f.mentions.filter(fresh).length;
      const reasons: string[] = [];
      let weight = 0;
      if (roles.length) {
        reasons.push(`${person ?? "Cette personne"} : ${roles.map((r) => r.label).join(", ")}`);
        weight += 30;
      }
      if (f.titled && !f.refusedAt) {
        reasons.push("le nom du groupe le cite");
        weight += 25;
      }
      if (f.filed && !f.refusedAt) {
        reasons.push("sa fiche y est rangée");
        weight += 20;
      }
      if (mentions >= (f.refusedAt ? MENTIONS_AFTER_REFUSAL : MENTIONS_NEEDED)) {
        reasons.push(`cité dans ${mentions} messages récents`);
        weight += 10 + Math.min(mentions, 9);
      }
      return { id: f.id, label: f.label, reasons, weight };
    })
    .filter((p) => p.reasons.length > 0)
    .sort((a, b) => b.weight - a.weight || a.label.localeCompare(b.label, "fr"))
    .slice(0, 3)
    .map(({ id, label, reasons }) => ({ id, label, reasons }));
}
