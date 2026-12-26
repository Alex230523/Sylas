import { z } from "zod";

/**
 * Le document de rédaction d'un mail (Communication V7, M11) : une représentation structurée et versionnée, à
 * identifiants de blocs stables, d'où sortent — sur la même révision — le rendu HTML et le rendu texte de l'envoi,
 * comme l'aperçu. Fichier pur, partagé par l'écran (aperçu, éditeur) et le serveur (envoi).
 *
 * Version 2 (étape 07B, 11.2) : le texte d'un bloc est une suite de passages (« runs ») portant leurs styles —
 * gras, italique, souligné, barré, taille, couleur, lien — et le document a des titres, listes, citations, encadrés,
 * séparateurs et tableaux. Un document de version 1 (paragraphes en texte brut, étape 07A) se lit sans perte.
 *
 * Le bouton (11.1) est un vrai lien HTML, lisible sans styles ni images, sans JavaScript ni formulaire ; en texte
 * brut il devient « Libellé — https://… ». Toute destination est gardée telle que saisie, sans réécriture ni suivi.
 */
export const DOC_VERSION = 2;

const color = z.string().regex(/^#[0-9a-f]{6}$/i, "couleur invalide");
const blockId = z.string().regex(/^[a-z0-9-]{1,40}$/);
const align = z.enum(["left", "center", "right"]);

export const BUTTON_DEFAULTS = {
  fill: "solid",
  bg: "#1d4ed8",
  fg: "#ffffff",
  align: "left",
  size: "normal",
  width: "auto",
} as const;

/** Un passage de texte et ses styles ; un lien est un passage qui porte une destination. */
export const runSchema = z.strictObject({
  text: z.string().max(20_000),
  b: z.literal(true).optional(),
  i: z.literal(true).optional(),
  u: z.literal(true).optional(),
  s: z.literal(true).optional(),
  color: color.optional(),
  size: z.enum(["small", "large"]).optional(),
  href: z.string().max(2000).optional(),
});
export type Run = z.infer<typeof runSchema>;
const runs = z.array(runSchema).max(500);

export const paragraphBlock = z.strictObject({ id: blockId, type: z.literal("paragraph"), runs, align: align.optional() });
export const headingBlock = z.strictObject({
  id: blockId,
  type: z.literal("heading"),
  level: z.union([z.literal(1), z.literal(2)]),
  runs,
  align: align.optional(),
});
export const listItemBlock = z.strictObject({
  id: blockId,
  type: z.literal("list-item"),
  ordered: z.boolean(),
  indent: z.number().int().min(0).max(3).default(0),
  runs,
});
export const quoteBlock = z.strictObject({ id: blockId, type: z.literal("quote"), runs });
export const calloutBlock = z.strictObject({ id: blockId, type: z.literal("callout"), title: z.string().max(120).optional(), runs });
export const dividerBlock = z.strictObject({ id: blockId, type: z.literal("divider") });
export const tableBlock = z.strictObject({
  id: blockId,
  type: z.literal("table"),
  header: z.boolean().default(true),
  rows: z
    .array(z.array(z.string().max(2000)).min(1).max(8))
    .min(1)
    .max(30)
    .refine((rows) => rows.every((r) => r.length === rows[0]!.length), "Toutes les lignes ont le même nombre de colonnes."),
});
export const buttonBlock = z.strictObject({
  id: blockId,
  type: z.literal("button"),
  label: z.string().max(120),
  href: z.string().max(2000),
  fill: z.enum(["solid", "outline"]).default(BUTTON_DEFAULTS.fill),
  bg: color.default(BUTTON_DEFAULTS.bg),
  fg: color.default(BUTTON_DEFAULTS.fg),
  align: align.default(BUTTON_DEFAULTS.align),
  size: z.enum(["compact", "normal", "large"]).default(BUTTON_DEFAULTS.size),
  width: z.enum(["auto", "full"]).default(BUTTON_DEFAULTS.width),
});

/**
 * Une image dans le texte (11.2, capacité 8) : elle désigne une pièce « inline » du brouillon, jamais une adresse
 * extérieure — rien n'est publié. Largeur seule, la hauteur suit (redimensionnement proportionnel).
 */
export const IMAGE_WIDTH = { min: 40, max: 600 } as const;
export const imageBlock = z.strictObject({
  id: blockId,
  type: z.literal("image"),
  attachmentId: z.uuid(),
  alt: z.string().max(300),
  width: z.number().int().min(IMAGE_WIDTH.min).max(IMAGE_WIDTH.max),
  align: align.default("left"),
});

const blockSchema = z.discriminatedUnion("type", [
  paragraphBlock,
  headingBlock,
  listItemBlock,
  quoteBlock,
  calloutBlock,
  dividerBlock,
  tableBlock,
  buttonBlock,
  imageBlock,
]);
const v2Schema = z.strictObject({ v: z.literal(2), blocks: z.array(blockSchema).max(400) });

// Version 1 (étape 07A) : paragraphes en texte brut et boutons. Lue telle quelle, montée en version 2 sans perte.
const v1Schema = z.strictObject({
  v: z.literal(1),
  blocks: z
    .array(
      z.discriminatedUnion("type", [
        z.strictObject({ id: blockId, type: z.literal("paragraph"), text: z.string().max(20_000) }),
        buttonBlock,
      ]),
    )
    .max(400),
});

export const composeDocSchema = z.union([v2Schema, v1Schema]).transform((doc): z.infer<typeof v2Schema> =>
  doc.v === 2
    ? doc
    : {
        v: 2,
        blocks: doc.blocks.map((b) =>
          b.type === "paragraph" ? { id: b.id, type: "paragraph" as const, runs: b.text ? [{ text: b.text }] : [] } : b,
        ),
      },
);

export type ParagraphBlock = z.infer<typeof paragraphBlock>;
export type HeadingBlock = z.infer<typeof headingBlock>;
export type ListItemBlock = z.infer<typeof listItemBlock>;
export type QuoteBlock = z.infer<typeof quoteBlock>;
export type CalloutBlock = z.infer<typeof calloutBlock>;
export type DividerBlock = z.infer<typeof dividerBlock>;
export type TableBlock = z.infer<typeof tableBlock>;
export type ButtonBlock = z.infer<typeof buttonBlock>;
export type ImageBlock = z.infer<typeof imageBlock>;
/** Le Content-ID d'une image du mail : le HTML la cite par `cid:`, la pièce inline la porte. */
export const inlineCid = (attachmentId: string) => `${attachmentId}@sylas`;
export type ComposeBlock = z.infer<typeof blockSchema>;
export type TextBlock = ParagraphBlock | HeadingBlock | ListItemBlock | QuoteBlock | CalloutBlock;
export type ComposeDoc = z.infer<typeof v2Schema>;

export const isTextBlock = (b: ComposeBlock): b is TextBlock =>
  b.type === "paragraph" || b.type === "heading" || b.type === "list-item" || b.type === "quote" || b.type === "callout";
export const plainText = (r: Run[]) => r.map((x) => x.text).join("");

/** Un brouillon en texte d'avant devient un document sans perte : un paragraphe par bloc de lignes. */
export function docFromText(text: string, newId: () => string): ComposeDoc {
  const parts = text.replace(/\r\n/g, "\n").split(/\n{2,}/);
  return { v: DOC_VERSION, blocks: parts.map((p) => ({ id: newId(), type: "paragraph" as const, runs: p ? [{ text: p }] : [] })) };
}

/** Fusionne les passages voisins de mêmes styles et retire les vides : deux états égaux ont la même forme. */
export function normalizeRuns(list: Run[]): Run[] {
  const out: Run[] = [];
  const key = (r: Run) => JSON.stringify({ ...r, text: undefined });
  for (const r of list) {
    if (!r.text) continue;
    const last = out.at(-1);
    if (last && key(last) === key(r)) last.text += r.text;
    else out.push({ ...r });
  }
  return out;
}

// ── Destinations (bouton, lien) ─────────────────────────────────────────────────────────────

export type HrefCheck = { ok: true; domain: string } | { ok: false; reason: string };

/** Adresse HTTPS absolue seulement : refuse le vide, le relatif, le mal formé et l'exécutable (javascript:, data:…). */
export function checkHref(href: string): HrefCheck {
  const value = href.trim();
  if (!value) return { ok: false, reason: "Indique l'adresse vers laquelle le lien mène." };
  if (/\s/.test(value)) return { ok: false, reason: "L'adresse contient un espace." };
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return { ok: false, reason: "Adresse incomplète : elle doit commencer par https://" };
  }
  if (url.protocol !== "https:")
    return {
      ok: false,
      reason: url.protocol === "http:" ? "L'adresse doit être sécurisée (https://)." : "Ce type d'adresse n'est pas permis.",
    };
  if (!url.hostname || !url.hostname.includes(".")) return { ok: false, reason: "L'adresse n'a pas de nom de domaine complet." };
  if (url.username || url.password) return { ok: false, reason: "Une adresse avec identifiant ou mot de passe n'est pas permise." };
  return { ok: true, domain: url.hostname };
}

/** Un lien dans le texte peut aussi ouvrir un mail ou un numéro : mailto: et tel: s'ajoutent à https://. */
export function checkLinkHref(href: string): HrefCheck {
  const value = href.trim();
  if (/^mailto:[^\s@]+@[^\s@]+\.[^\s@]+$/i.test(value)) return { ok: true, domain: value.slice(7) };
  if (/^tel:\+?[0-9 ().-]{4,20}$/i.test(value)) return { ok: true, domain: value.slice(4) };
  return checkHref(value);
}

/** Un lien interne ou privé (réseau local, Tailscale) : les destinataires externes ne pourront probablement pas l'ouvrir. */
export function isPrivateHref(href: string): boolean {
  let host: string;
  try {
    host = new URL(href.trim()).hostname.toLowerCase();
  } catch {
    return false;
  }
  return (
    host === "localhost" ||
    /\.(local|internal|lan|home|ts\.net)$/.test(host) ||
    /^(10|127)\.\d+\.\d+\.\d+$/.test(host) ||
    /^192\.168\.\d+\.\d+$/.test(host) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(host) ||
    /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(host)
  );
}

// ── Contraste des couleurs (WCAG) ──────────────────────────────────────────────────────────

function luminance(hex: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
}

/** Les couleurs réellement lues : un bouton « contour » écrit sa couleur sur le fond blanc du mail. */
export function buttonColors(b: Pick<ButtonBlock, "fill" | "bg" | "fg">): { text: string; background: string } {
  return b.fill === "outline" ? { text: b.bg, background: "#ffffff" } : { text: b.fg, background: b.bg };
}

/** 4,5:1 au moins (texte du bouton) ; sinon on propose le blanc ou le presque-noir, le plus lisible des deux. */
export function readableText(background: string): string {
  return contrastRatio("#ffffff", background) >= contrastRatio("#111111", background) ? "#ffffff" : "#111111";
}

/** Couleurs de texte proposées : toutes lisibles sur le fond blanc d'un mail (4,5:1 au moins). */
export const TEXT_COLORS = [
  { value: "#111827", label: "Noir" },
  { value: "#1d4ed8", label: "Bleu" },
  { value: "#047857", label: "Vert" },
  { value: "#b91c1c", label: "Rouge" },
  { value: "#7c3aed", label: "Violet" },
  { value: "#4b5563", label: "Gris" },
] as const;

/** Au-delà, un tableau déborde presque toujours sur un téléphone (390 px). */
export const TABLE_PHONE_COLUMNS = 4;

// ── Contrôles avant insertion et avant envoi ──────────────────────────────────────────────────

export type DocIssue = { blockId: string; level: "error" | "warning"; message: string };

export function checkDoc(doc: ComposeDoc): DocIssue[] {
  const issues: DocIssue[] = [];
  for (const b of doc.blocks) {
    if (b.type === "button") {
      if (!b.label.trim()) issues.push({ blockId: b.id, level: "error", message: "Un bouton n'a pas de texte." });
      const href = checkHref(b.href);
      if (!href.ok)
        issues.push({ blockId: b.id, level: "error", message: `Bouton « ${b.label.trim() || "sans texte"} » : ${href.reason}` });
      else if (isPrivateHref(b.href))
        issues.push({
          blockId: b.id,
          level: "warning",
          message: `Bouton « ${b.label.trim()} » : ce lien semble interne (${href.domain}) ; un destinataire externe ne pourra sans doute pas l'ouvrir.`,
        });
      const { text, background } = buttonColors(b);
      if (contrastRatio(text, background) < 4.5)
        issues.push({
          blockId: b.id,
          level: "warning",
          message: `Bouton « ${b.label.trim()} » : le texte est peu lisible sur sa couleur.`,
        });
      continue;
    }
    if (b.type === "image") {
      if (!b.alt.trim())
        issues.push({
          blockId: b.id,
          level: "warning",
          message: "Une image n'a pas de texte alternatif : une messagerie qui bloque les images ou un lecteur d'écran n'en dira rien.",
        });
      continue;
    }
    if (b.type === "table") {
      const columns = b.rows[0]!.length;
      if (columns > TABLE_PHONE_COLUMNS)
        issues.push({
          blockId: b.id,
          level: "warning",
          message: `Un tableau a ${columns} colonnes : sur un téléphone, il débordera probablement.`,
        });
      continue;
    }
    if (!isTextBlock(b)) continue;
    for (const r of b.runs) {
      if (r.href !== undefined) {
        const href = checkLinkHref(r.href);
        if (!href.ok) issues.push({ blockId: b.id, level: "error", message: `Lien « ${r.text.trim() || "sans texte"} » : ${href.reason}` });
        else if (isPrivateHref(r.href))
          issues.push({ blockId: b.id, level: "warning", message: `Lien « ${r.text.trim()} » : ce lien semble interne (${href.domain}).` });
      }
      if (r.color && contrastRatio(r.color, "#ffffff") < 4.5)
        issues.push({
          blockId: b.id,
          level: "warning",
          message: `Le texte « ${r.text.trim().slice(0, 40)} » est peu lisible dans sa couleur.`,
        });
    }
  }
  return issues;
}

// ── Rendus (aperçu et envoi) ──────────────────────────────────────────────────────────────────

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const escapeLines = (s: string) => escapeHtml(s).replace(/\n/g, "<br>");

const SIZES = {
  compact: { font: 14, padY: 8, padX: 16 },
  normal: { font: 16, padY: 12, padX: 20 },
  large: { font: 18, padY: 16, padX: 28 },
} as const;
const RUN_SIZES = { small: "13px", large: "18px" } as const;

/** Un passage en HTML : balises sémantiques pour les styles, un vrai lien souligné pour une destination. */
export function runHtml(r: Run): string {
  let html = escapeLines(r.text);
  if (r.b) html = `<strong>${html}</strong>`;
  if (r.i) html = `<em>${html}</em>`;
  if (r.u) html = `<u>${html}</u>`;
  if (r.s) html = `<s>${html}</s>`;
  const style = [r.color ? `color:${r.color}` : "", r.size ? `font-size:${RUN_SIZES[r.size]}` : ""].filter(Boolean).join(";");
  if (style && r.href === undefined) html = `<span style="${style}">${html}</span>`;
  if (r.href !== undefined)
    html = `<a href="${escapeHtml(r.href.trim())}" style="color:${r.color ?? "#1d4ed8"};text-decoration:underline${r.size ? `;font-size:${RUN_SIZES[r.size]}` : ""}">${html}</a>`;
  return html;
}
export const runsHtml = (list: Run[]) => list.map(runHtml).join("");

function buttonHtml(b: ButtonBlock): string {
  const { text, background } = buttonColors(b);
  const size = SIZES[b.size];
  const style = [
    `display:${b.width === "full" ? "block" : "inline-block"}`,
    `background-color:${background}`,
    `color:${text}`,
    `border:2px solid ${b.bg}`,
    `border-radius:10px`,
    `padding:${size.padY}px ${size.padX}px`,
    `font-family:Arial,Helvetica,sans-serif`,
    `font-size:${size.font}px`,
    `font-weight:600`,
    `line-height:1.25`,
    `text-decoration:none`,
    `text-align:center`,
    `max-width:100%`,
    `box-sizing:border-box`,
  ].join(";");
  const label = escapeLines(b.label.trim());
  // Un vrai lien : sans styles il reste un lien souligné qui porte son libellé.
  return `<p style="margin:16px 0;text-align:${b.align}"><a href="${escapeHtml(b.href.trim())}" style="${style}">${label}</a></p>`;
}

const alignStyle = (a: "left" | "center" | "right" | undefined) => (a && a !== "left" ? `;text-align:${a}` : "");

function blockHtml(b: Exclude<ComposeBlock, ListItemBlock>, images: Record<string, string>): string {
  switch (b.type) {
    case "image": {
      const src = images[b.attachmentId] ?? `cid:${inlineCid(b.attachmentId)}`;
      return `<p style="margin:12px 0;text-align:${b.align}"><img src="${escapeHtml(src)}" alt="${escapeHtml(b.alt.trim())}" width="${b.width}" style="max-width:100%;height:auto;border:0"></p>`;
    }
    case "paragraph":
      return b.runs.length ? `<p style="margin:0 0 12px${alignStyle(b.align)}">${runsHtml(b.runs)}</p>` : "";
    case "heading": {
      if (!b.runs.length) return "";
      const tag = b.level === 1 ? "h2" : "h3";
      const size = b.level === 1 ? "22px" : "18px";
      return `<${tag} style="margin:18px 0 8px;font-size:${size};line-height:1.3${alignStyle(b.align)}">${runsHtml(b.runs)}</${tag}>`;
    }
    case "quote":
      if (!b.runs.length) return "";
      return `<blockquote style="margin:12px 0;padding:4px 0 4px 12px;border-left:3px solid #9ca3af;color:#374151">${runsHtml(b.runs)}</blockquote>`;
    case "callout":
      if (!b.runs.length && !b.title?.trim()) return "";
      // Lisible sans couleur : un cadre et un titre en gras portent le sens, le fond n'est qu'un appoint.
      return `<div style="margin:12px 0;padding:12px 14px;border:1px solid #9ca3af;border-radius:8px;background-color:#f3f4f6">${
        b.title?.trim() ? `<p style="margin:0 0 4px;font-weight:700">${escapeHtml(b.title.trim())}</p>` : ""
      }<p style="margin:0">${runsHtml(b.runs)}</p></div>`;
    case "divider":
      return `<hr style="border:0;border-top:1px solid #d1d5db;margin:16px 0">`;
    case "table": {
      const cell = (tag: "th" | "td", text: string) =>
        `<${tag} style="border:1px solid #d1d5db;padding:6px 8px;text-align:left;vertical-align:top">${escapeLines(text)}</${tag}>`;
      const rows = b.rows.map((row, i) => `<tr>${row.map((c) => cell(b.header && i === 0 ? "th" : "td", c)).join("")}</tr>`);
      return `<table style="border-collapse:collapse;margin:12px 0;max-width:100%">${rows.join("")}</table>`;
    }
    case "button":
      return buttonHtml(b);
  }
}

/** Les éléments de liste voisins forment une liste ; un changement de type ouvre une nouvelle liste. */
function groupBlocks(blocks: ComposeBlock[]): (ComposeBlock | ListItemBlock[])[] {
  const out: (ComposeBlock | ListItemBlock[])[] = [];
  for (const b of blocks) {
    const last = out.at(-1);
    if (b.type === "list-item" && Array.isArray(last) && last[0]!.ordered === b.ordered) last.push(b);
    else out.push(b.type === "list-item" ? [b] : b);
  }
  return out;
}

/** Le corps HTML (fragment), sans aucun contrôle d'édition ni identifiant de bloc ni métadonnée interne. */
// ── Signature mise en forme (étape 13A) ─────────────────────────────────────────────────────────

/** Une signature : son texte, et ses passages quand Alex lui a donné des styles (gras, couleur, lien…). */
export type SignatureText = { body: string; runs: Run[] | null; logo?: SignatureLogo | null };

/** Le logo d'une signature (étape 17C), sous son texte : une image gardée par SYLAS, sa description, sa largeur, son lien. */
export const LOGO_WIDTH = { min: 40, max: 300, usual: 140 } as const;
export const signatureLogoSchema = z.strictObject({
  id: z.uuid(),
  alt: z.string().trim().min(1, "Décris le logo en quelques mots.").max(120),
  width: z.number().int().min(LOGO_WIDTH.min).max(LOGO_WIDTH.max),
  href: z
    .string()
    .trim()
    .max(2000)
    .superRefine((href, ctx) => {
      const check = checkHref(href);
      if (!check.ok) ctx.addIssue({ code: "custom", message: `Lien du logo : ${check.reason}` });
    })
    .optional(),
});
export type SignatureLogo = z.infer<typeof signatureLogoSchema>;
/** Distinct d'une image du texte : le même identifiant ne peut pas désigner les deux. */
export const logoCid = (id: string) => `logo-${id}@sylas`;
function logoHtml(logo: SignatureLogo, images: Record<string, string>): string {
  const src = images[logo.id] ?? `cid:${logoCid(logo.id)}`;
  const img = `<img src="${escapeHtml(src)}" alt="${escapeHtml(logo.alt)}" width="${logo.width}" style="display:block;width:${logo.width}px;max-width:100%;height:auto;border:0">`;
  // Un bloc à part, sans texte : une messagerie qui bloque les images n'affiche que la description.
  return `<div style="margin:10px 0 0">${logo.href ? `<a href="${escapeHtml(logo.href)}" style="display:inline-block;text-decoration:none">${img}</a>` : img}</div>`;
}
export const SIGNATURE_MAX = 2000;
export const signatureRunsSchema = z
  .array(runSchema)
  .max(100)
  .superRefine((list, ctx) => {
    if (plainText(list).length > SIGNATURE_MAX) ctx.addIssue({ code: "custom", message: "La signature est trop longue." });
    for (const r of list) {
      const check = r.href === undefined ? null : checkLinkHref(r.href);
      if (check && !check.ok) ctx.addIssue({ code: "custom", message: `Lien « ${r.text.trim()} » : ${check.reason}` });
    }
  });

/** Les passages d'une signature, sans blancs autour ; un texte retouché sans ses styles l'emporte sur eux. */
export function signatureRuns(signature: string | SignatureText | null | undefined): Run[] {
  if (!signature) return [];
  const body = typeof signature === "string" ? signature : signature.body;
  const styled = typeof signature === "string" ? null : signature.runs;
  const list = styled && plainText(styled) === body ? styled : [{ text: body }];
  const text = plainText(list);
  return sliceRuns(list, text.length - text.trimStart().length, text.trimEnd().length);
}
/** Des styles utiles ? Un simple texte n'en garde pas : `null`. */
export const styledRuns = (list: Run[]): Run[] | null => {
  const clean = normalizeRuns(list);
  return clean.some((r) => Object.keys(r).length > 1) ? clean : null;
};

/** Ce qui s'ajoute au document : la signature (avant la citation, une seule) et la citation protégée. */
export type RenderExtra = { quote?: string | null; images?: Record<string, string>; signature?: string | SignatureText | null };

export function renderHtml(doc: ComposeDoc, extra: RenderExtra = {}): string {
  const body = groupBlocks(doc.blocks)
    .map((g) => {
      if (!Array.isArray(g)) return blockHtml(g as Exclude<ComposeBlock, ListItemBlock>, extra.images ?? {});
      const tag = g[0]!.ordered ? "ol" : "ul";
      const items = g.map(
        (li) => `<li style="margin:0 0 4px${li.indent ? `;margin-left:${li.indent * 24}px` : ""}">${runsHtml(li.runs)}</li>`,
      );
      return `<${tag} style="margin:0 0 12px;padding-left:24px">${items.join("")}</${tag}>`;
    })
    .filter(Boolean)
    .join("\n");
  const quote = extra.quote
    ? `\n<blockquote style="margin:16px 0 0;padding-left:12px;border-left:2px solid #cccccc;color:#555555">${escapeLines(extra.quote)}</blockquote>`
    : "";
  // La signature suit le texte, avant la citation : le séparateur « -- » la fait reconnaître des logiciels de mail.
  const signed = signatureRuns(extra.signature);
  const logo = typeof extra.signature === "object" ? extra.signature?.logo : null;
  const signature = signed.length
    ? `\n<div style="margin:16px 0 0;color:#374151">-- <br>${runsHtml(signed)}${logo ? logoHtml(logo, extra.images ?? {}) : ""}</div>`
    : "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111111">\n${body}${signature}${quote}\n</div>`;
}

/** Le texte d'un passage : un lien garde son libellé et montre sa destination, une seule fois. */
const runText = (r: Run) => (r.href !== undefined && r.href.trim() !== r.text.trim() ? `${r.text} (${r.href.trim()})` : r.text);
const runsText = (list: Run[]) => list.map(runText).join("");

/** Le rendu texte de la même révision : un bouton devient « Libellé — https://… », jamais une adresse inventée. */
export function renderText(doc: ComposeDoc, extra: RenderExtra = {}): string {
  const parts: string[] = [];
  for (const g of groupBlocks(doc.blocks)) {
    if (Array.isArray(g)) {
      // La numérotation suit le niveau : une sous-liste repart à 1, le niveau du dessus reprend où il en était.
      const counters: number[] = [];
      const lines = g.map((li) => {
        counters.length = li.indent + 1;
        counters[li.indent] = (counters[li.indent] ?? 0) + 1;
        return `${"   ".repeat(li.indent)}${li.ordered ? `${counters[li.indent]}.` : "•"} ${runsText(li.runs)}`;
      });
      parts.push(lines.join("\n"));
      continue;
    }
    const b = g;
    switch (b.type) {
      case "button":
        parts.push(`${b.label.trim().replace(/\s*\n\s*/g, " ")} — ${b.href.trim()}`);
        break;
      case "image":
        parts.push(`[Image : ${b.alt.trim() || "sans description"}]`);
        break;
      case "divider":
        parts.push("————————");
        break;
      case "table":
        parts.push(
          b.rows
            .map((row, i) => {
              const line = row.map((c) => c.replace(/\s*\n\s*/g, " ")).join(" | ");
              return b.header && i === 0 ? `${line}\n${row.map(() => "---").join(" | ")}` : line;
            })
            .join("\n"),
        );
        break;
      case "quote":
        parts.push(
          runsText(b.runs)
            .split("\n")
            .map((l) => `> ${l}`)
            .join("\n"),
        );
        break;
      case "callout":
        parts.push([b.title?.trim(), runsText(b.runs)].filter(Boolean).join("\n"));
        break;
      default:
        parts.push(runsText((b as TextBlock).runs).replace(/\s+$/, ""));
    }
  }
  return [
    ...parts.filter((p) => p.trim().length > 0),
    ...(signatureRuns(extra.signature).length ? [`-- \n${runsText(signatureRuns(extra.signature))}`] : []),
    ...(extra.quote ? [extra.quote] : []),
  ].join("\n\n");
}

export function hasButtons(doc: ComposeDoc | null): boolean {
  return Boolean(doc?.blocks.some((b) => b.type === "button"));
}

// ── Opérations sur les passages (sélection exprimée en positions dans le texte du bloc) ───────────

/** Les passages du segment [start, end[ (positions en caractères dans le texte du bloc). */
export function sliceRuns(list: Run[], start: number, end: number): Run[] {
  const out: Run[] = [];
  let pos = 0;
  for (const r of list) {
    const from = Math.max(start, pos);
    const to = Math.min(end, pos + r.text.length);
    if (to > from) out.push({ ...r, text: r.text.slice(from - pos, to - pos) });
    pos += r.text.length;
  }
  return out;
}

/** Remplace le segment [start, end[ par d'autres passages (coller, renommer un lien, découper un bloc). */
export function replaceRange(list: Run[], start: number, end: number, insert: Run[]): Run[] {
  const total = plainText(list).length;
  return normalizeRuns([...sliceRuns(list, 0, start), ...insert, ...sliceRuns(list, end, total)]);
}

/**
 * Remplace le texte du segment [start, end[ en gardant les styles et les liens (assistant de rédaction, M10 n° 17) :
 * chaque caractère conservé garde le style qu'il avait, un caractère ajouté prend celui du caractère qui le
 * précède. Corriger « acceuil » en gras laisse « accueil » en gras, et un lien dont on corrige le libellé reste un
 * lien vers la même adresse.
 */
export function rewriteRange(list: Run[], start: number, end: number, text: string): Run[] {
  const old = sliceRuns(list, start, end);
  const styles: Omit<Run, "text">[] = [];
  for (const r of old) {
    const { text: t, ...style } = r;
    for (let k = 0; k < t.length; k++) styles.push(style);
  }
  const before = old.map((r) => r.text).join("");
  const fallback = styles[0] ?? (start > 0 ? (({ text: _t, ...st }) => st)(sliceRuns(list, start - 1, start)[0] ?? { text: "" }) : {});
  const chosen: Omit<Run, "text">[] = new Array(text.length);
  const n = before.length;
  const m = text.length;
  if (n * m <= 4_000_000 && n > 0) {
    const table: Uint16Array[] = Array.from({ length: n + 1 }, () => new Uint16Array(m + 1));
    for (let i = n - 1; i >= 0; i--)
      for (let j = m - 1; j >= 0; j--)
        table[i]![j] = before[i] === text[j] ? table[i + 1]![j + 1]! + 1 : Math.max(table[i + 1]![j]!, table[i]![j + 1]!);
    let i = 0;
    let j = 0;
    while (j < m) {
      if (i < n && before[i] === text[j]) chosen[j++] = styles[i++]!;
      else if (i < n && table[i + 1]![j]! >= table[i]![j + 1]!) i++;
      else {
        chosen[j] = j > 0 ? chosen[j - 1]! : (styles[i] ?? fallback);
        j++;
      }
    }
  } else for (let j = 0; j < m; j++) chosen[j] = fallback;
  const insert: Run[] = [];
  for (let j = 0; j < m; j++) {
    const last = insert.at(-1);
    if (last && JSON.stringify({ ...last, text: "" }) === JSON.stringify({ ...chosen[j], text: "" })) last.text += text[j];
    else insert.push({ ...chosen[j], text: text[j]! });
  }
  return replaceRange(list, start, end, insert);
}

type RunPatch = Partial<Omit<Run, "text">>;

/** Applique (ou retire, valeur `undefined`) des styles au segment, sans toucher au texte ni aux autres styles. */
export function patchRange(list: Run[], start: number, end: number, patch: RunPatch): Run[] {
  if (end <= start) return list;
  const middle = sliceRuns(list, start, end).map((r) => {
    const next: Run = { ...r };
    for (const [k, v] of Object.entries(patch) as [keyof RunPatch, RunPatch[keyof RunPatch]][]) {
      if (v === undefined) delete next[k];
      else (next as Record<string, unknown>)[k] = v;
    }
    return next;
  });
  return replaceRange(list, start, end, middle);
}

export type Mark = "b" | "i" | "u" | "s";

/** Le style porté par tout le segment ? (état « actif » d'un bouton de la barre). */
export function hasMark(list: Run[], start: number, end: number, mark: Mark): boolean {
  if (end <= start) {
    const at = runAt(list, start);
    return Boolean(at?.[mark]);
  }
  const part = sliceRuns(list, start, end).filter((r) => r.text.length);
  return part.length > 0 && part.every((r) => r[mark]);
}

/** Gras, italique, souligné, barré : retiré si tout le segment le porte, ajouté sinon. Combinables. */
export function toggleMark(list: Run[], start: number, end: number, mark: Mark): Run[] {
  return patchRange(list, start, end, { [mark]: hasMark(list, start, end, mark) ? undefined : true });
}

/** Le passage sous le curseur (celui qui se termine juste avant, à la jonction de deux passages). */
export function runAt(list: Run[], offset: number): Run | null {
  let pos = 0;
  for (const r of list) {
    if (offset > pos && offset <= pos + r.text.length) return r;
    pos += r.text.length;
  }
  return offset === 0 ? (list[0] ?? null) : null;
}

/** L'étendue d'un lien autour d'une position : pour le modifier ou le retirer sans toucher au texte. */
export function linkExtent(list: Run[], offset: number): { start: number; end: number; href: string } | null {
  let pos = 0;
  const spans: { start: number; end: number; href: string | undefined }[] = [];
  for (const r of list) {
    spans.push({ start: pos, end: pos + r.text.length, href: r.href });
    pos += r.text.length;
  }
  const i = spans.findIndex((s) => s.href !== undefined && offset >= s.start && offset <= s.end);
  if (i < 0) return null;
  const href = spans[i]!.href!;
  let a = i;
  let b = i;
  while (a > 0 && spans[a - 1]!.href === href) a--;
  while (b < spans.length - 1 && spans[b + 1]!.href === href) b++;
  return { start: spans[a]!.start, end: spans[b]!.end, href };
}
