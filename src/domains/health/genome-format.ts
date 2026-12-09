/**
 * Données génétiques brutes (pur). Les tests grand public exportent un
 * fichier texte d'environ 600 000 lignes : un identifiant de variant (rsid),
 * sa place, et les deux lettres lues. SYLAS n'en garde que « rsid génotype »
 * et n'interprète rien : il retrouve le génotype des marqueurs qu'Alex suit.
 */
export const GENOME_PROVIDERS = {
  "23andme": "23andMe",
  ancestry: "AncestryDNA",
  myheritage: "MyHeritage",
  ftdna: "FamilyTreeDNA",
  other: "Autre",
} as const;
export type GenomeProvider = keyof typeof GENOME_PROVIDERS;

/** Un rsid (« rs4988235 ») ou un identifiant interne de 23andMe (« i3000001 »). */
export function isRsid(value: string): boolean {
  return /^(rs|i)\d{1,12}$/.test(value);
}

export function normalizeRsid(value: string): string {
  return value.trim().toLowerCase();
}

/** Le fournisseur, d'après les commentaires d'en-tête du fichier. */
export function detectProvider(text: string): GenomeProvider {
  const head = text.slice(0, 4000).toLowerCase();
  if (head.includes("23andme")) return "23andme";
  if (head.includes("ancestrydna") || /allele1\s+allele2/.test(head)) return "ancestry";
  if (head.includes("myheritage")) return "myheritage";
  if (head.includes("familytreedna") || head.includes("family tree dna")) return "ftdna";
  return "other";
}

const GENOTYPE = /^[ACGTDI-]{1,2}$/;

/**
 * Lit le fichier brut : les lignes « rsid chromosome position génotype »
 * (23andMe), « … allele1 allele2 » (AncestryDNA) ou en CSV entre guillemets
 * (MyHeritage, FamilyTreeDNA). Rend « rsid\tgénotype » par ligne, trié, sans
 * doublon, et le nombre de lignes illisibles (en-têtes compris).
 */
export function parseRawGenome(text: string): { provider: GenomeProvider; compact: string; count: number; unreadable: number } {
  const provider = detectProvider(text);
  const genotypes = new Map<string, string>();
  let unreadable = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const cells = (line.includes(",") ? line.split(",") : line.split(/\s+/)).map((c) => c.replace(/^"|"$/g, "").trim());
    const rsid = normalizeRsid(cells[0] ?? "");
    if (!isRsid(rsid) || cells.length < 4) {
      unreadable++;
      continue;
    }
    const genotype = (cells.length >= 5 ? `${cells[3]}${cells[4]}` : cells[3]!).toUpperCase().replace(/0/g, "-");
    if (!GENOTYPE.test(genotype)) {
      unreadable++;
      continue;
    }
    genotypes.set(rsid, genotype);
  }
  const compact = [...genotypes.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([rsid, g]) => `${rsid}\t${g}`)
    .join("\n");
  return { provider, compact, count: genotypes.size, unreadable };
}

/** Le génotype d'un rsid dans le texte compact (trié) : une recherche par dichotomie sur les lignes. */
export function lookupGenotype(compact: string, rsid: string): string | null {
  const wanted = normalizeRsid(rsid);
  const lines = compact.split("\n");
  let lo = 0;
  let hi = lines.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const [id, genotype] = lines[mid]!.split("\t");
    if (id === wanted) return genotype ?? null;
    if (id! < wanted) lo = mid + 1;
    else hi = mid - 1;
  }
  return null;
}
