import { matchName } from "./format";

/**
 * Communication V7, étape 09D (C11) : regrouper les variantes d'une compétence (« fundraising », « levée de fonds »)
 * sans jamais réécrire le terme d'origine. Une liste courte et lisible, puis une règle simple (casse, accents,
 * pluriels) ; un terme inconnu reste seul plutôt que d'être rapproché à tort.
 */
const VARIANTS: readonly (readonly [label: string, ...terms: string[]])[] = [
  ["Collecte de fonds", "fundraising", "fund raising", "levée de fonds", "récolte de fonds", "recherche de fonds"],
  ["Réseaux sociaux", "social media", "community management", "community manager", "gestion des réseaux sociaux"],
  ["Comptabilité", "compta", "accounting", "tenue des comptes"],
  ["Gestion de projet", "project management", "gestion de projets", "chef de projet"],
  ["Graphisme", "graphic design", "design graphique", "graphiste"],
  ["Photographie", "photo", "photography", "photographe"],
  ["Traduction", "translation", "traducteur", "traductrice"],
  ["Ressources humaines", "RH", "HR", "human resources"],
  ["Premiers secours", "first aid", "secourisme", "secouriste"],
  ["Développement web", "web development", "dev web", "développeur web", "développeuse web"],
  ["Subsides", "subventions", "subsidies", "grants", "dossiers de subsides", "demande de subsides"],
  ["Parrainage", "sponsoring", "sponsorship", "recherche de sponsors"],
  ["Événementiel", "event management", "organisation d'événements"],
  ["Droit", "juridique", "legal", "conseil juridique"],
];

const base = (term: string) =>
  matchName(term)
    .replace(/[’']/g, " ")
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim()
    .split(" ")
    .map((w) => (w.length > 3 ? w.replace(/[sx]$/, "") : w))
    .join(" ");

const KEYS = new Map<string, { key: string; label: string }>();
for (const [label, ...terms] of VARIANTS) for (const t of [label, ...terms]) KEYS.set(base(t), { key: base(label), label });

/** La clé de regroupement d'un terme. */
export function skillKey(term: string): string {
  const b = base(term);
  return KEYS.get(b)?.key ?? b;
}

/** Le nom d'un groupe : celui de la liste, sinon le terme tel qu'il est écrit. */
export function skillGroupLabel(term: string): string {
  return KEYS.get(base(term))?.label ?? term.trim();
}

/** Ce qu'on cherche désigne-t-il cette compétence ? Variante connue, ou tous les mots cherchés présents. */
export function skillMatches(query: string, term: string): boolean {
  if (!base(query)) return false;
  if (skillKey(query) === skillKey(term)) return true;
  const words = new Set([...base(term).split(" "), ...skillKey(term).split(" ")]);
  return base(query)
    .split(" ")
    .every((w) => words.has(w));
}
