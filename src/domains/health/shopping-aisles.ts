/**
 * Rayons de la liste de courses, dans l'ordre où on les croise en magasin. Un article sans rayon
 * choisi est rangé d'après son nom : une devinette simple, par mots connus, qu'Alex corrige en
 * choisissant le rayon à l'ajout. Rien n'est envoyé à une IA pour ça.
 */
export const AISLES = [
  { id: "fruits-legumes", label: "Fruits et légumes" },
  { id: "boulangerie", label: "Boulangerie" },
  { id: "frais", label: "Frais" },
  { id: "viande-poisson", label: "Viande et poisson" },
  { id: "epicerie", label: "Épicerie" },
  { id: "surgeles", label: "Surgelés" },
  { id: "boissons", label: "Boissons" },
  { id: "hygiene", label: "Hygiène et pharmacie" },
  { id: "maison", label: "Maison" },
  { id: "autres", label: "Autres" },
] as const;

export type AisleId = (typeof AISLES)[number]["id"];
export const AISLE_IDS = AISLES.map((a) => a.id) as [AisleId, ...AisleId[]];

/** Débuts de mots, sans accents. */
const WORDS: [AisleId, string[]][] = [
  ["surgeles", ["surgel", "glace", "sorbet", "frites"]],
  [
    "hygiene",
    [
      "dentifrice",
      "brosse a dent",
      "savon",
      "shampo",
      "gel douche",
      "deodorant",
      "rasoir",
      "coton",
      "mouchoir",
      "papier toilette",
      "pq",
      "pansement",
      "creme solaire",
      "paracetamol",
      "vitamine",
      "magnesium",
      "complement",
      "lentilles de contact",
      "serviette hygien",
      "tampon",
      "couche",
    ],
  ],
  [
    "maison",
    [
      "lessive",
      "adoucissant",
      "liquide vaisselle",
      "tablette",
      "eponge",
      "sac poubelle",
      "essuie",
      "sopalin",
      "nettoyant",
      "javel",
      "vinaigre menager",
      "ampoule",
      "pile",
      "filtre",
      "bougie",
      "allumette",
      "papier alu",
      "film alimentaire",
      "papier cuisson",
      "croquette",
      "litiere",
    ],
  ],
  ["boissons", ["eau", "jus", "soda", "coca", "limonade", "biere", "vin", "cidre", "sirop", "the glace", "kombucha", "boisson"]],
  [
    "boulangerie",
    ["pain", "baguette", "croissant", "brioche", "pistolet", "viennoiserie", "tarte", "gateau", "couque", "cramique", "sandwich"],
  ],
  [
    "viande-poisson",
    [
      "viande",
      "poulet",
      "dinde",
      "boeuf",
      "hache",
      "steak",
      "porc",
      "jambon",
      "lardon",
      "saucisse",
      "saucisson",
      "bacon",
      "agneau",
      "veau",
      "poisson",
      "saumon",
      "thon frais",
      "cabillaud",
      "crevette",
      "moule",
      "scampi",
      "americain",
      "filet",
    ],
  ],
  [
    "frais",
    [
      "lait",
      "oeuf",
      "beurre",
      "yaourt",
      "yogourt",
      "fromage",
      "creme",
      "skyr",
      "mozzarella",
      "parmesan",
      "feta",
      "gruyere",
      "comte",
      "margarine",
      "tofu",
      "houmous",
      "pate feuilletee",
      "pate brisee",
      "pizza fraiche",
    ],
  ],
  [
    "fruits-legumes",
    [
      "banane",
      "pomme",
      "poire",
      "orange",
      "citron",
      "clementine",
      "mandarine",
      "fraise",
      "framboise",
      "myrtille",
      "raisin",
      "kiwi",
      "mangue",
      "ananas",
      "avocat",
      "melon",
      "peche",
      "abricot",
      "tomate",
      "salade",
      "laitue",
      "concombre",
      "courgette",
      "aubergine",
      "poivron",
      "carotte",
      "oignon",
      "echalote",
      "ail",
      "poireau",
      "chou",
      "brocoli",
      "epinard",
      "champignon",
      "patate",
      "haricot vert",
      "celeri",
      "betterave",
      "radis",
      "potiron",
      "courge",
      "chicon",
      "endive",
      "gingembre",
      "persil",
      "basilic",
      "coriandre",
      "menthe",
      "fruit",
      "legume",
    ],
  ],
  [
    "epicerie",
    [
      "pate",
      "riz",
      "cafe",
      "the",
      "sucre",
      "farine",
      "sel",
      "poivre",
      "huile",
      "vinaigre",
      "moutarde",
      "mayonnaise",
      "ketchup",
      "sauce",
      "conserve",
      "boite",
      "thon",
      "sardine",
      "lentille",
      "pois chiche",
      "haricot",
      "cereale",
      "muesli",
      "granola",
      "avoine",
      "flocon",
      "biscuit",
      "chocolat",
      "confiture",
      "miel",
      "choco",
      "pate a tartiner",
      "chips",
      "noix",
      "amande",
      "noisette",
      "cacahuete",
      "epice",
      "bouillon",
      "levure",
      "semoule",
      "quinoa",
      "couscous",
      "nouille",
      "soupe",
      "compote",
      "bonbon",
    ],
  ],
];

/** Minuscules, sans accents, « œ » ouvert, espaces simples : la clé qui fait compter « Œufs » et « oeufs » ensemble. */
export function shoppingKey(label: string): string {
  return label
    .toLowerCase()
    .replaceAll("œ", "oe")
    .replaceAll("æ", "ae")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

/** Le rayon deviné d'après le nom ; « autres » quand aucun mot connu n'y est. */
export function guessAisle(label: string): AisleId {
  const text = ` ${shoppingKey(label)}`;
  // « Épinards surgelés » va au congélateur, quel que soit le légume.
  if (text.includes(" surgel")) return "surgeles";
  let best: { aisle: AisleId; length: number } | null = null;
  for (const [aisle, words] of WORDS) {
    for (const word of words) {
      // En début de mot seulement (« pain » ne range pas « copain ») ; le mot le plus long l'emporte (« vinaigre » sur « vin »).
      if (text.includes(` ${word}`) && (!best || word.length > best.length)) best = { aisle, length: word.length };
    }
  }
  return best?.aisle ?? "autres";
}

/** Range des articles par rayon, dans l'ordre du magasin ; un rayon vide n'apparaît pas. */
/** L'ordre complet des rayons : ceux de `order` d'abord (inconnus et doublons ignorés), puis les autres dans l'ordre habituel. */
export function aisleOrder(order: readonly string[] = []): AisleId[] {
  const known = order.filter((id, i): id is AisleId => (AISLE_IDS as string[]).includes(id) && order.indexOf(id) === i);
  return [...known, ...AISLE_IDS.filter((id) => !known.includes(id))];
}

export function groupByAisle<T extends { aisle: AisleId }>(
  items: T[],
  order: readonly string[] = [],
): { id: AisleId; label: string; items: T[] }[] {
  return aisleOrder(order)
    .map((id) => ({ id, label: AISLES.find((a) => a.id === id)!.label, items: items.filter((i) => i.aisle === id) }))
    .filter((g) => g.items.length > 0);
}

/**
 * Ce que le potager donne déjà et qui est aussi sur la liste : « Ail » au jardin et « Ail, 2 têtes » à acheter.
 * Comparaison sur le mot, au singulier comme au pluriel (« tomate » et « tomates »).
 */
export function alreadyInGarden(harvest: string[], shopping: string[]): string[] {
  const words = new Set(shopping.flatMap((label) => shoppingKey(label).split(" ")).map((w) => w.replace(/s$/, "")));
  return harvest.filter((name) => {
    const key = shoppingKey(name).split(" ")[0]?.replace(/s$/, "");
    return !!key && words.has(key);
  });
}

/** La liste en texte, rayon par rayon, pour la coller dans un message. */
export function shoppingText(items: { label: string; quantity: string | null; aisle: AisleId }[]): string {
  return groupByAisle(items)
    .map((g) => `${g.label}\n${g.items.map((i) => `- ${i.label}${i.quantity ? ` (${i.quantity})` : ""}`).join("\n")}`)
    .join("\n\n");
}

export type ShoppingEntry = { label: string; quantity: string | null };

/** Au plus autant d'articles d'un coup : au-delà, c'est une liste collée par erreur. */
export const ENTRY_MAX = 30;

const UNITS = "kg|g|l|cl|ml|boîtes?|boites?|paquets?|bouteilles?|pots?|sachets?|tranches?|canettes?|packs?|x";
const QUANTITY = new RegExp(`^(\\d+(?:[.,]\\d+)?)\\s*(?:(${UNITS})\\b\\.?)?\\s*(?:de\\s+|d['’]\\s*)?(.+)$`, "iu");

/**
 * Ce qu'Alex tape dans le champ unique (ADR 0080) : « lait, 2 œufs, 1 kg de farine » donne trois
 * articles. Une virgule, un point-virgule ou un retour à la ligne sépare ; un nombre en tête (et son
 * unité) devient la quantité ; le nom prend une majuscule. Un nombre seul reste un nom (« 7up »).
 */
export function parseShoppingEntry(text: string): ShoppingEntry[] {
  const entries: ShoppingEntry[] = [];
  // Une virgule entre deux chiffres est une décimale (« 1,5 l »), pas une séparation.
  for (const raw of text.split(/(?<!\d),|,(?!\d)|[;\n]/)) {
    const part = raw.trim().replace(/\s+/g, " ");
    if (!part) continue;
    const match = QUANTITY.exec(part);
    // « 7up » : le nombre est collé au nom, sans unité ni espace : ce n'est pas une quantité.
    const glued = match && !match[2] && !/^\d+(?:[.,]\d+)?\s/.test(part);
    const name = match && !glued ? match[3]!.trim() : part;
    const quantity = match && !glued ? `${match[1]}${match[2] ? ` ${match[2].toLowerCase()}` : ""}` : null;
    if (!name) continue;
    entries.push({ label: (name.charAt(0).toUpperCase() + name.slice(1)).slice(0, 200), quantity });
    if (entries.length === ENTRY_MAX) break;
  }
  return entries;
}
