/**
 * Prises de sang (pur) : une valeur d'analyse, son repère par rapport à la
 * zone normale, la lecture d'un compte rendu collé (une analyse par ligne),
 * et les séries d'une même analyse dans le temps (graphiques).
 */
export type LabValue = {
  analyte: string;
  value: number;
  unit: string | null;
  low: number | null;
  high: number | null;
};

export type LabFlag = "low" | "high" | "normal";

/** Sous la zone, au-dessus, ou dedans ; rien si la zone n'est pas connue. */
export function labFlag(v: Pick<LabValue, "value" | "low" | "high">): LabFlag | null {
  if (v.low === null && v.high === null) return null;
  if (v.low !== null && v.value < v.low) return "low";
  if (v.high !== null && v.value > v.high) return "high";
  return "normal";
}

export const LAB_FLAG_LABELS: Record<LabFlag, string> = { low: "bas", high: "haut", normal: "dans la norme" };

/** Une même analyse sous deux orthographes (« Fer sérique », « fer serique ») : même clé. */
export function analyteKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

const NUMBER = String.raw`[-+]?\d+(?:[.,]\d+)?`;
const toNumber = (s: string) => Number(s.replace(",", "."));

/**
 * Lit un compte rendu collé, une analyse par ligne. Formes reconnues :
 * « Ferritine 45 µg/L 30-400 », « Hémoglobine : 14,2 g/dL (13,0 - 17,0) »,
 * « TSH 2.1 mUI/L < 4 », « Vitamine D 18 ng/mL > 30 ». Une ligne sans
 * valeur chiffrée (titre, commentaire) est rendue à part, pour qu'Alex voie
 * ce qui n'a pas été repris.
 */
export function parseLabText(text: string): { values: LabValue[]; skipped: string[] } {
  const values: LabValue[] = [];
  const skipped: string[] = [];
  const line = new RegExp(
    String.raw`^(?<name>.*?[\p{L})])\s*[:=]?\s+(?<value>${NUMBER})\s*(?<unit>\d+(?:[²³]|\^\d+)?\/[^\s()<>≤≥]+|[^\d\s()<>≤≥\-–][^\s()<>≤≥]*)?\s*(?<range>.*)$`,
    "u",
  );
  for (const raw of text.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    const m = line.exec(trimmed);
    if (!m?.groups) {
      skipped.push(trimmed);
      continue;
    }
    const { name, value, unit, range } = m.groups as { name: string; value: string; unit?: string; range: string };
    let low: number | null = null;
    let high: number | null = null;
    const r = range.replace(/[()[\]]/g, " ").trim();
    const between = new RegExp(String.raw`^(${NUMBER})\s*(?:-|–|à|a)\s*(${NUMBER})`).exec(r);
    const below = new RegExp(String.raw`^(?:<|≤|<=|inf\.?)\s*(${NUMBER})`, "i").exec(r);
    const above = new RegExp(String.raw`^(?:>|≥|>=|sup\.?)\s*(${NUMBER})`, "i").exec(r);
    if (between) [low, high] = [toNumber(between[1]!), toNumber(between[2]!)];
    else if (below) high = toNumber(below[1]!);
    else if (above) low = toNumber(above[1]!);
    values.push({
      analyte: name.trim().slice(0, 120),
      value: toNumber(value),
      unit: unit ? unit.slice(0, 30) : null,
      low,
      high,
    });
  }
  return { values, skipped };
}

export type LabSeries = {
  key: string;
  analyte: string;
  unit: string | null;
  /** Zone normale de la dernière analyse (elle change parfois d'un laboratoire à l'autre). */
  low: number | null;
  high: number | null;
  points: { day: string; value: number }[];
};

/**
 * Une série par analyse, du plus ancien au plus récent : le nom et l'unité
 * de la dernière mesure. Les analyses mesurées au moins deux fois d'abord
 * (celles qui font une courbe), puis par nom.
 */
export function labSeries(reports: readonly { takenOn: string; values: readonly LabValue[] }[]): LabSeries[] {
  const series = new Map<string, LabSeries>();
  const ordered = [...reports].sort((a, b) => a.takenOn.localeCompare(b.takenOn));
  for (const report of ordered) {
    for (const v of report.values) {
      const key = analyteKey(v.analyte);
      if (!key) continue;
      const s = series.get(key) ?? { key, analyte: v.analyte, unit: v.unit, low: v.low, high: v.high, points: [] };
      Object.assign(s, { analyte: v.analyte, unit: v.unit ?? s.unit, low: v.low, high: v.high });
      const same = s.points.find((p) => p.day === report.takenOn);
      if (same) same.value = v.value;
      else s.points.push({ day: report.takenOn, value: v.value });
      series.set(key, s);
    }
  }
  return [...series.values()].sort(
    (a, b) => Number(b.points.length > 1) - Number(a.points.length > 1) || a.analyte.localeCompare(b.analyte, "fr"),
  );
}
