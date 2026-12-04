/**
 * Trouvailles du Homestead (lot 11, ADR 0038) : libellés et fonctions pures,
 * partagés par le cœur, l'import de Notion, le worker et l'écran.
 */

export const FIND_KINDS = { product: "Équipement", idea: "Idée", resource: "Lien utile" } as const;
export type FindKind = keyof typeof FIND_KINDS;
export const FIND_KIND_IDS = Object.keys(FIND_KINDS) as [FindKind, ...FindKind[]];

export const FIND_STATUSES = {
  inbox: "À trier",
  to_review: "À regarder",
  shortlisted: "Retenu",
  chosen: "Choisi",
  rejected: "Écarté",
  owned: "Déjà à moi",
} as const;
export type FindStatus = keyof typeof FIND_STATUSES;
export const FIND_STATUS_IDS = Object.keys(FIND_STATUSES) as [FindStatus, ...FindStatus[]];
/** Statuts d'une trouvaille triée (« à trier » n'est jamais choisi à la main). */
export const SORTED_STATUS_IDS = FIND_STATUS_IDS.filter((s) => s !== "inbox") as [FindStatus, ...FindStatus[]];

/**
 * Thèmes : ceux du catalogue de la page Notion « Projet Homestead », plus
 * « Construction » et « Outils de design ». `words` reconnaît un titre de
 * section du catalogue (sans accents, en minuscules).
 */
export const FIND_THEMES = {
  energy: { label: "Énergie et domotique", words: ["energie", "domotique"] },
  water: { label: "Eau", words: ["eau", "traitement"] },
  garden: { label: "Jardin et nature", words: ["jardin", "nature", "compost", "biodiversite"] },
  climate: { label: "Chaleur et air", words: ["temperature", "air", "chauffage"] },
  wellness: { label: "Spa, bien-être et sport", words: ["spa", "bien", "sauna", "sport", "massage"] },
  aquarium: { label: "Aquariums", words: ["aquarium"] },
  pets: { label: "Animaux", words: ["animaux", "chats", "chiens"] },
  security: { label: "Sécurité", words: ["securite"] },
  tech: { label: "Tech et son", words: ["tech", "son"] },
  decor: { label: "Déco et mobilier", words: ["deco", "mobilier", "inspiration"] },
  kitchen: { label: "Cuisine", words: ["cuisine"] },
  building: { label: "Construction et architecture", words: ["construction", "architecture", "maison"] },
  design: { label: "Outils de design", words: ["outils", "design"] },
  robotics: { label: "Robotique et éducation", words: ["robotique", "education"] },
  other: { label: "Autres", words: ["autres", "innovations", "ressources"] },
} as const;
export type FindTheme = keyof typeof FIND_THEMES;
export const FIND_THEME_IDS = Object.keys(FIND_THEMES) as [FindTheme, ...FindTheme[]];

/** Sans accents, en minuscules, sans emoji ni ponctuation de tête : pour comparer des titres. */
export function fold(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^\p{L}\p{N}&'’ -]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Thème d'un titre de section du catalogue ; `null` si aucun mot ne correspond. */
export function themeOfHeading(heading: string): FindTheme | null {
  const words = fold(heading)
    .split(/[ &'’-]+/)
    .filter(Boolean);
  // Un mot court (« eau », « air », « son ») doit être exact ; un long peut être un début (« aquariums »).
  const hit = (w: string) => words.some((word) => (w.length <= 3 ? word === w : word.startsWith(w)));
  for (const id of FIND_THEME_IDS) if (FIND_THEMES[id].words.some(hit)) return id;
  return null;
}

/** Paramètres de suivi retirés d'un lien (le même produit partagé deux fois reste un seul). */
const TRACKING = /^(utm_[a-z]+|fbclid|gclid|igshid|igsh|si|mc_[a-z]+|ref|ref_src|spm|share_id)$/i;

/** Lien propre (http ou https, sans fragment ni suivi) ; `null` s'il n'est pas utilisable. */
export function cleanUrl(value: string): string | null {
  const raw = value.trim().replace(/[),.;!?»"']+$/, "");
  if (!/^https?:\/\/\S+$/i.test(raw) || raw.length > 1000) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (url.username || url.password) return null;
    url.hash = "";
    for (const key of [...url.searchParams.keys()]) if (TRACKING.test(key)) url.searchParams.delete(key);
    return url.href;
  } catch {
    return null;
  }
}

/** Site d'un lien, sans « www. » (« eau-claire.com »). */
export function siteOf(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "").slice(0, 120) || null;
  } catch {
    return null;
  }
}

/**
 * Ce qu'Alex a tapé, collé, partagé ou dicté → le lien (le premier) et le
 * texte qui l'entoure. « https://eau-claire.example.test pour la piscine » donne le
 * lien et « pour la piscine ».
 */
export function splitInput(input: string): { url: string | null; text: string } {
  const value = input.replace(/\s+/g, " ").trim();
  const match = /https?:\/\/[^\s<>"]+/i.exec(value);
  const url = match ? cleanUrl(match[0]) : null;
  const text = (match ? value.replace(match[0], " ") : value).replace(/\s+/g, " ").trim();
  return { url, text };
}

/** Titre provisoire d'une trouvaille à trier : le texte, sinon le site, sinon « Trouvaille ». */
export function provisionalTitle(input: { text: string; url: string | null }): string {
  if (input.text) return input.text.length > 120 ? `${input.text.slice(0, 117).trimEnd()}…` : input.text;
  return siteOf(input.url) ?? "Trouvaille";
}

/** « ✅ Écologique » → ["pros", "Écologique"] ; une ligne sans signe → ["note", …]. */
export function prosOrCons(line: string): ["pros" | "cons" | "note", string] {
  const value = line.trim();
  if (/^(✅|✔️?|\+)\s*/u.test(value)) return ["pros", value.replace(/^(✅|✔️?|\+)\s*/u, "").trim()];
  if (/^(❌|✖️?|✗)\s*/u.test(value)) return ["cons", value.replace(/^(❌|✖️?|✗)\s*/u, "").trim()];
  return ["note", value];
}
