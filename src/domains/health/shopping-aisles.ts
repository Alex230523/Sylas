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
export function groupByAisle<T extends { aisle: AisleId }>(items: T[]): { id: AisleId; label: string; items: T[] }[] {
  return AISLES.map((a) => ({ id: a.id, label: a.label, items: items.filter((i) => i.aisle === a.id) })).filter((g) => g.items.length > 0);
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
