import { AppError } from "../../lib/errors";
import { ZipReader } from "../../lib/unzip";
import { parseCsv } from "../sport/strava-archive";

/**
 * Ouvrir un fichier de contacts : classeur Excel (.xlsx), CSV ou vCard. Pur, sans base. Le format vient des octets, jamais
 * du nom. Rien n'est interprété ici : un tableau de textes, ou des cartes.
 */
export const IMPORT_FORMATS = ["xlsx", "csv", "vcf"] as const;
export type ImportFormat = (typeof IMPORT_FORMATS)[number];
export const MAX_IMPORT_ROWS = 2000;
export const MAX_IMPORT_COLUMNS = 80;

/** `line` : le numéro de la ligne dans le fichier, pour la retrouver. */
export type TableRow = { line: number; cells: string[] };
export type ImportTable = { format: "xlsx" | "csv"; sheets: string[]; sheet: number; rows: TableRow[]; date1904: boolean };
export type ImportCards = { format: "vcf"; cards: { line: number; text: string }[]; groups: number };

/** UTF-8, UTF-16 (Outlook, Excel « texte Unicode »), sinon l'encodage de Windows : un vieux CSV garde ses accents. */
export function decodeText(bytes: Buffer): string {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes);
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder("windows-1252").decode(bytes);
  }
}

/** Le séparateur le plus présent hors guillemets dans les premières lignes ; Excel en français écrit « ; ». */
export function guessSeparator(text: string): string {
  const counts = new Map([
    [";", 0],
    ["\t", 0],
    [",", 0],
  ]);
  let quoted = false;
  let lines = 0;
  for (const c of text.slice(0, 50_000)) {
    if (c === '"') quoted = !quoted;
    else if (!quoted && c === "\n" && ++lines >= 5) break;
    else if (!quoted && counts.has(c)) counts.set(c, counts.get(c)! + 1);
  }
  return [...counts].reduce((best, next) => (next[1] > best[1] ? next : best))[0];
}

const entities: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const xmlText = (value: string) =>
  value
    .replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_m, e: string) => {
      if (e[0] !== "#") return entities[e.toLowerCase()]!;
      const code = e[1]!.toLowerCase() === "x" ? parseInt(e.slice(2), 16) : Number(e.slice(1));
      return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : "";
    })
    // Un retour à la ligne écrit par Excel.
    .replace(/_x000[dD]_/g, "");
/** Les textes d'un bloc, sans la transcription phonétique (japonais). */
const richText = (xml: string) =>
  [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, "").matchAll(/<t\b[^>]*?(?:\/>|>([\s\S]*?)<\/t>)/g)].map((m) => xmlText(m[1] ?? "")).join("");
const attr = (attributes: string, name: string) => {
  const found = new RegExp(`(?:^|\\s)${name}="([^"]*)"`).exec(attributes);
  return found ? xmlText(found[1]!) : null;
};
function columnIndex(ref: string): number {
  let n = 0;
  for (const c of /^[A-Z]{1,3}/.exec(ref)?.[0] ?? "") n = n * 26 + c.charCodeAt(0) - 64;
  return n - 1;
}

function readWorkbook(bytes: Buffer, wanted: number | undefined): ImportTable {
  const zip = new ZipReader(bytes);
  const book = zip.text("xl/workbook.xml");
  if (!book) throw new AppError("INVALID_INPUT", "Cette archive n'est pas un classeur Excel (.xlsx).");
  const targets = new Map(
    [...(zip.text("xl/_rels/workbook.xml.rels") ?? "").matchAll(/<Relationship\b([^>]*)>/g)].map((m) => [
      attr(m[1]!, "Id"),
      attr(m[1]!, "Target") ?? "",
    ]),
  );
  const sheets = [...book.matchAll(/<sheet\b([^>]*)>/g)]
    .map((m) => ({ name: attr(m[1]!, "name") ?? "Feuille", state: attr(m[1]!, "state"), target: targets.get(attr(m[1]!, "r:id")) }))
    .filter((s) => s.target && (s.state === null || s.state === "visible"))
    .slice(0, 50);
  if (!sheets.length) throw new AppError("INVALID_INPUT", "Ce classeur n'a aucune feuille lisible.");
  const shared = [...(zip.text("xl/sharedStrings.xml") ?? "").matchAll(/<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g)].map((m) =>
    richText(m[1] ?? ""),
  );
  const read = (index: number): TableRow[] => {
    const target = sheets[index]!.target!;
    const xml = zip.text(target.startsWith("/") ? target.slice(1) : `xl/${target}`) ?? "";
    const rows: TableRow[] = [];
    let line = 0;
    for (const r of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      line = Number(attr(r[1]!, "r")) || line + 1;
      const cells: string[] = [];
      let next = 0;
      for (const c of (r[2] ?? "").matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const ref = attr(c[1]!, "r");
        const column = ref ? columnIndex(ref) : next;
        next = column + 1;
        if (column < 0 || column >= MAX_IMPORT_COLUMNS) continue;
        const type = attr(c[1]!, "t");
        const raw = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(c[2] ?? "")?.[1] ?? "";
        cells[column] =
          type === "s"
            ? (shared[Number(raw)] ?? "")
            : type === "inlineStr"
              ? richText(c[2] ?? "")
              : type === "e"
                ? ""
                : plainNumber(xmlText(raw), type);
      }
      const full = Array.from(cells, (v) => (v ?? "").trim());
      if (full.some(Boolean)) rows.push({ line, cells: full });
      if (rows.length > MAX_IMPORT_ROWS + 1) throw tooMany();
    }
    return rows;
  };
  // Sans choix : la première feuille qui contient quelque chose.
  let sheet = wanted !== undefined && sheets[wanted] ? wanted : 0;
  let rows = read(sheet);
  if (wanted === undefined) while (!rows.length && sheet < sheets.length - 1) rows = read(++sheet);
  return { format: "xlsx", sheets: sheets.map((s) => s.name), sheet, rows, date1904: /<workbookPr\b[^>]*date1904="(1|true)"/.test(book) };
}

/** Excel écrit les longs numéros « 3.2470123456E10 » : on rend les chiffres. */
function plainNumber(value: string, type: string | null): string {
  if (type !== null && type !== "n") return value;
  if (!/e/i.test(value)) return value;
  const n = Number(value);
  return Number.isSafeInteger(n) ? String(n) : value;
}

const tooMany = () =>
  new AppError("TOO_LARGE", `Au plus ${MAX_IMPORT_ROWS.toLocaleString("fr-BE")} contacts par fichier : coupe-le en plusieurs.`);

function readTable(text: string): ImportTable {
  const rows = parseCsv(text, guessSeparator(text)).map((cells, i) => ({
    line: i + 1,
    cells: cells.slice(0, MAX_IMPORT_COLUMNS).map((c) => c.trim()),
  }));
  if (rows.length > MAX_IMPORT_ROWS + 1) throw tooMany();
  return { format: "csv", sheets: [], sheet: 0, rows: rows.filter((r) => r.cells.some(Boolean)), date1904: false };
}

/** vCard 2.1 (vieux Android) : « =C3=A9 » redevient « é », sauts de ligne compris. */
export function decodeQuotedPrintable(text: string): string {
  const out: string[] = [];
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i]!;
    const colon = line.indexOf(":");
    if (colon < 0 || !/;(ENCODING=)?QUOTED-PRINTABLE/i.test(line.slice(0, colon))) {
      out.push(line);
      continue;
    }
    while (line.endsWith("=") && i + 1 < lines.length) line = line.slice(0, -1) + lines[++i]!;
    const latin = /CHARSET=(ISO-8859-1|WINDOWS-1252)/i.test(line.slice(0, colon));
    const bytes = Buffer.from(
      line.slice(colon + 1).replace(/=([0-9A-F]{2})/gi, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))),
      // Un caractère non codé reste tel quel : il est dans la même plage d'octets.
      "latin1",
    );
    const value = latin ? new TextDecoder("windows-1252").decode(bytes) : bytes.toString("utf8");
    out.push(line.slice(0, colon).replace(/;(ENCODING=)?QUOTED-PRINTABLE|;CHARSET=[^;:]+/gi, "") + ":" + value.replace(/\r?\n/g, "\\n"));
  }
  return out.join("\n");
}

function readCards(text: string): ImportCards {
  const cards: ImportCards["cards"] = [];
  let groups = 0;
  let current: string[] | null = null;
  let start = 0;
  decodeQuotedPrintable(text)
    .split("\n")
    .forEach((line, i) => {
      if (/^BEGIN:VCARD\s*$/i.test(line)) {
        current = [];
        start = i + 1;
      }
      current?.push(line);
      if (current && /^END:VCARD\s*$/i.test(line)) {
        const card = current.join("\n");
        if (/^(X-ADDRESSBOOKSERVER-)?KIND:group\s*$/im.test(card)) groups++;
        else cards.push({ line: start, text: card });
        current = null;
      }
    });
  if (cards.length > MAX_IMPORT_ROWS) throw tooMany();
  return { format: "vcf", cards, groups };
}

export function openImportFile(bytes: Buffer, sheet?: number): ImportTable | ImportCards {
  if (!bytes.length) throw new AppError("INVALID_INPUT", "Ce fichier est vide.");
  if (bytes.length > 4 && bytes.readUInt16BE(0) === 0x504b) return readWorkbook(bytes, sheet);
  if (bytes.length > 8 && bytes.readUInt32BE(0) === 0xd0cf11e0)
    throw new AppError(
      "INVALID_INPUT",
      "Ancien format Excel, ou classeur protégé : enregistre-le au format .xlsx sans mot de passe, ou en CSV.",
    );
  const text = decodeText(bytes).replace(/^\ufeff/, "");
  if (text.slice(0, 100_000).includes("\0")) throw new AppError("INVALID_INPUT", "Choisis un fichier Excel (.xlsx), CSV ou vCard (.vcf).");
  if (/^\s*BEGIN:VCARD/i.test(text)) return readCards(text);
  return readTable(text);
}
