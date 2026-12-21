import { crc32 } from "node:zlib";
import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import { audit, type Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { directoryInput, searchDirectory, type DirectoryEntry } from "./directory";
import { buildVCard } from "./vcard";

/**
 * Exports du carnet (Communication V7, C3) : CSV UTF-8, Excel, vCard et PDF, sur une sélection, les résultats
 * filtrés ou le carnet complet. Rien n'est envoyé à un tiers : le fichier est rendu au navigateur d'Alex.
 *
 * Jamais exportés : notes privées, idées de cadeaux, champs libres, coordonnées bancaires, adresse exacte.
 * Les numéros restent du texte (pas de « 32470… » transformé en nombre) et aucune cellule ne devient une formule.
 */

export const EXPORT_FORMATS = ["csv", "xlsx", "vcf", "pdf"] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];
export const FORMAT_LABELS: Record<ExportFormat, string> = {
  csv: "CSV (UTF-8)",
  xlsx: "Excel (XLSX)",
  vcf: "vCard (carnet d'adresses)",
  pdf: "PDF (liste paginée)",
};

export const EXPORT_COLUMNS = [
  { id: "name", label: "Nom affiché" },
  { id: "given", label: "Prénom" },
  { id: "family", label: "Nom" },
  { id: "job", label: "Fonction" },
  { id: "organization", label: "Organisation" },
  { id: "emails", label: "Adresses mail" },
  { id: "phones", label: "Téléphones" },
  { id: "birthday", label: "Anniversaire" },
  { id: "tags", label: "Étiquettes" },
  { id: "projects", label: "Projets" },
  { id: "last_exchange", label: "Dernier échange" },
] as const;
export const EXPORT_OMISSIONS = ["notes privées", "idées de cadeaux", "champs libres", "coordonnées bancaires", "adresses exactes"];

export const exportInput = directoryInput.omit({ limit: true }).extend({
  format: z.enum(EXPORT_FORMATS),
  scope: z.enum(["selection", "filtered", "all"]),
});
export type ExportInput = z.input<typeof exportInput>;

const day = (d: Date | null) => (d ? d.toISOString().slice(0, 10) : "");
const pad = (n: number) => String(n).padStart(2, "0");

export function exportRows(people: DirectoryEntry[]): string[][] {
  return people.map((p) => [
    p.displayName,
    p.givenName ?? "",
    p.familyName ?? "",
    p.jobTitle ?? "",
    p.organization ?? "",
    p.emails.map((e) => e.value).join("; "),
    p.phones.map((e) => e.value).join("; "),
    p.birthday ? `${p.birthday.year ? `${p.birthday.year}-` : "--"}${pad(p.birthday.month)}-${pad(p.birthday.day)}` : "",
    p.tags.join("; "),
    p.projects.map((x) => x.label).join("; "),
    day(p.lastExchangeAt),
  ]);
}

/** Une cellule qui commencerait par =, +, -, @ ou une tabulation serait lue comme une formule : on la neutralise. */
export function safeCell(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

export function toCsv(header: string[], rows: string[][]): string {
  const cell = (v: string) => {
    const s = safeCell(v);
    return /[",\n\r;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  // Le BOM fait lire l'UTF-8 (et donc les accents) à Excel ; les fins de ligne CRLF suivent la RFC 4180.
  return `\uFEFF${[header, ...rows].map((r) => r.map(cell).join(",")).join("\r\n")}\r\n`;
}

const xml = (v: string) =>
  v
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");

/** Classeur Excel minimal : une feuille, toutes les cellules en texte (« inlineStr »), donc jamais de formule. */
export function toXlsx(header: string[], rows: string[][]): Buffer {
  const col = (n: number) => {
    let s = "";
    for (let i = n + 1; i > 0; i = Math.floor((i - 1) / 26)) s = String.fromCharCode(65 + ((i - 1) % 26)) + s;
    return s;
  };
  const sheetRows = [header, ...rows]
    .map(
      (r, y) =>
        `<row r="${y + 1}">${r
          .map(
            (v, x) => `<c r="${col(x)}${y + 1}" t="inlineStr"${y === 0 ? ' s="1"' : ""}><is><t xml:space="preserve">${xml(v)}</t></is></c>`,
          )
          .join("")}</row>`,
    )
    .join("");
  const files: [string, string][] = [
    [
      "[Content_Types].xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>`,
    ],
    [
      "_rels/.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
    ],
    [
      "xl/workbook.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Contacts" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    ],
    [
      "xl/_rels/workbook.xml.rels",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>`,
    ],
    [
      "xl/styles.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs><cellXfs count="2"><xf numFmtId="49" fontId="0" fillId="0" borderId="0" applyNumberFormat="1"/><xf numFmtId="49" fontId="1" fillId="0" borderId="0" applyFont="1" applyNumberFormat="1"/></cellXfs></styleSheet>`,
    ],
    [
      "xl/worksheets/sheet1.xml",
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`,
    ],
  ];
  return zipStore(files.map(([name, text]) => [name, Buffer.from(text, "utf8")]));
}

/** Archive ZIP sans compression (méthode « stored ») : assez pour un classeur, et rien à dépendre d'une bibliothèque. */
export function zipStore(files: [string, Buffer][]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const [name, data] of files) {
    const nameBytes = Buffer.from(name, "utf8");
    const crc = crc32(data) >>> 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0x0800, 6); // noms en UTF-8
    local.writeUInt16LE(0, 8);
    local.writeUInt32LE(0, 10);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(nameBytes.length, 26);
    local.writeUInt16LE(0, 28);
    parts.push(local, nameBytes, data);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0);
    entry.writeUInt16LE(20, 4);
    entry.writeUInt16LE(20, 6);
    entry.writeUInt16LE(0x0800, 8);
    entry.writeUInt16LE(0, 10);
    entry.writeUInt32LE(0, 12);
    entry.writeUInt32LE(crc, 16);
    entry.writeUInt32LE(data.length, 20);
    entry.writeUInt32LE(data.length, 24);
    entry.writeUInt16LE(nameBytes.length, 28);
    entry.writeUInt32LE(offset, 42);
    central.push(entry, nameBytes);
    offset += 30 + nameBytes.length + data.length;
  }
  const centralSize = central.reduce((n, b) => n + b.length, 0);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(files.length, 8);
  end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(centralSize, 12);
  end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

/** vCard 3.0, une fiche par personne, adresses et numéros multiples gardés, sans la note privée. */
export function toVcf(people: DirectoryEntry[], now = new Date()): string {
  return people
    .map((p) =>
      buildVCard(
        p.id,
        {
          givenName: p.givenName ?? (p.familyName ? null : p.displayName),
          familyName: p.familyName,
          organization: p.organization,
          jobTitle: p.jobTitle,
          emails: p.emails,
          phones: p.phones,
          birthday: p.birthday,
        },
        now,
      ),
    )
    .join("");
}

// ── PDF ────────────────────────────────────────────────────────────────────────────────────────

/** Les caractères hors Latin-1 que la police standard ne sait pas écrire deviennent leur équivalent le plus proche. */
function winAnsi(text: string): string {
  const map: Record<string, string> = {
    "\u2019": "'",
    "\u2018": "'",
    "\u201C": '"',
    "\u201D": '"',
    "\u2013": "-",
    "\u2014": "-",
    "\u2026": "...",
    "\u00A0": " ",
    "\u202F": " ",
  };
  return [...text]
    .map((c) => map[c] ?? c)
    .map((c) => (c.charCodeAt(0) <= 0xff ? c : "?"))
    .join("");
}
const pdfString = (text: string) => `(${winAnsi(text).replace(/[\\()]/g, (c) => `\\${c}`)})`;

/** Liste paginée A4 paysage : en-tête répété, numéro de page, une ligne par personne, texte tronqué à la colonne. */
export function toPdf(title: string, header: string[], rows: string[][], widths: number[]): Buffer {
  const pageW = 842;
  const pageH = 595;
  const margin = 36;
  const lineH = 14;
  const perPage = Math.floor((pageH - 2 * margin - 40) / lineH) - 1;
  const fit = (text: string, width: number) => {
    const max = Math.max(3, Math.floor(width / 4.6));
    const clean = text.replace(/\s+/g, " ");
    return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
  };
  const pages: string[] = [];
  const total = Math.max(1, Math.ceil(rows.length / perPage));
  for (let page = 0; page < total; page++) {
    const slice = rows.slice(page * perPage, (page + 1) * perPage);
    let y = pageH - margin;
    const ops: string[] = [`BT /F2 13 Tf ${margin} ${y} Td ${pdfString(title)} Tj ET`];
    y -= 26;
    const line = (cells: string[], font: string) => {
      let x = margin;
      cells.forEach((cell, i) => {
        ops.push(`BT /${font} 8 Tf ${x} ${y} Td ${pdfString(fit(cell, widths[i]!))} Tj ET`);
        x += widths[i]!;
      });
      y -= lineH;
    };
    line(header, "F2");
    for (const r of slice) line(r, "F1");
    ops.push(`BT /F1 8 Tf ${pageW - margin - 60} ${margin - 12} Td ${pdfString(`Page ${page + 1} / ${total}`)} Tj ET`);
    pages.push(ops.join("\n"));
  }
  const objects: string[] = [];
  const add = (body: string) => objects.push(body) - 1 + 1;
  const catalog = add("<< /Type /Catalog /Pages 2 0 R >>");
  add("PAGES");
  const font1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const font2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
  const kids: number[] = [];
  for (const content of pages) {
    const bytes = Buffer.from(content, "latin1");
    const stream = add(`<< /Length ${bytes.length} >>\nstream\n${content}\nendstream`);
    kids.push(
      add(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pageW} ${pageH}] /Resources << /Font << /F1 ${font1} 0 R /F2 ${font2} 0 R >> >> /Contents ${stream} 0 R >>`,
      ),
    );
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
  let out = "%PDF-1.4\n%\xE2\xE3\xCF\xD3\n";
  const offsets: number[] = [];
  objects.forEach((body, i) => {
    offsets.push(Buffer.byteLength(out, "latin1"));
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = Buffer.byteLength(out, "latin1");
  out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n${offsets.map((o) => `${String(o).padStart(10, "0")} 00000 n \n`).join("")}`;
  out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, "latin1");
}

// ── Préparation et production ──────────────────────────────────────────────────────────────────

async function peopleFor(db: Queryable, input: z.infer<typeof exportInput>): Promise<DirectoryEntry[]> {
  const { format: _format, scope, ...filter } = input;
  if (scope === "selection" && !filter.ids?.length) throw new AppError("INVALID_INPUT", "Aucune personne sélectionnée.");
  const base = scope === "all" ? { sort: filter.sort } : scope === "selection" ? { ids: filter.ids, sort: filter.sort } : filter;
  return (await searchDirectory(db, { ...base, limit: 5000 })).people;
}

/** Ce que l'export produira, avant de le produire : format, nombre de fiches, colonnes et omissions. */
export async function previewExport(db: Queryable, input: ExportInput) {
  const data = exportInput.parse(input);
  const people = await peopleFor(db, data);
  return {
    format: data.format,
    count: people.length,
    columns:
      data.format === "vcf"
        ? ["Nom", "Organisation", "Fonction", "Adresses mail", "Téléphones", "Anniversaire"]
        : EXPORT_COLUMNS.map((c) => c.label),
    omitted: EXPORT_OMISSIONS,
    sample: people.slice(0, 3).map((p) => p.displayName),
  };
}

/** Produit le fichier, et le note au journal d'audit (combien, quel format ; jamais un nom). */
export async function exportPeople(
  db: Queryable,
  input: ExportInput,
  actor: Actor,
  now = new Date(),
): Promise<{ fileName: string; contentType: string; body: Buffer; count: number }> {
  const data = exportInput.parse(input);
  const people = await peopleFor(db, data);
  const header = EXPORT_COLUMNS.map((c) => c.label);
  const rows = exportRows(people);
  const stamp = now.toISOString().slice(0, 10);
  let body: Buffer;
  let contentType: string;
  if (data.format === "csv") {
    body = Buffer.from(toCsv(header, rows), "utf8");
    contentType = "text/csv; charset=utf-8";
  } else if (data.format === "xlsx") {
    body = toXlsx(header, rows);
    contentType = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  } else if (data.format === "vcf") {
    body = Buffer.from(toVcf(people, now), "utf8");
    contentType = "text/vcard; charset=utf-8";
  } else {
    // Le PDF garde les colonnes qui tiennent sur une page paysage.
    const keep = [0, 3, 4, 5, 6, 9, 10];
    body = toPdf(
      `Contacts - ${people.length} fiche${people.length > 1 ? "s" : ""} - ${stamp}`,
      keep.map((i) => header[i]!),
      rows.map((r) => keep.map((i) => r[i]!)),
      [130, 95, 120, 150, 105, 95, 75],
    );
    contentType = "application/pdf";
  }
  await withTransaction(db, async (client) => {
    await audit(client, {
      actor,
      action: "crm.exported",
      target: `contacts:${data.format}`,
      details: { format: data.format, people: people.length, scope: data.scope },
    });
    await emitEvent(client, { type: "crm.exported", actor, payload: { format: data.format, people: people.length } });
  });
  return { fileName: `contacts-${stamp}.${data.format}`, contentType, body, count: people.length };
}
