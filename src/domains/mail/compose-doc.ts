import { z } from "zod";

/**
 * Le document de rédaction d'un mail (Communication V7, M11) : une représentation structurée et versionnée, à
 * identifiants de blocs stables, d'où sortent — sur la même révision — le rendu HTML et le rendu texte de l'envoi,
 * comme l'aperçu. Fichier pur, partagé par l'écran (aperçu) et le serveur (envoi).
 *
 * Le bouton (11.1) est un vrai lien HTML, lisible sans styles ni images, sans JavaScript ni formulaire ; en texte
 * brut il devient « Libellé — https://… ». Sa destination est gardée telle que saisie (paramètres et fragment
 * compris), sans réécriture ni suivi de clic ; elle doit être une adresse HTTPS absolue.
 */
export const DOC_VERSION = 1;

const color = z.string().regex(/^#[0-9a-f]{6}$/i, "couleur invalide");
const blockId = z.string().regex(/^[a-z0-9-]{1,40}$/);

export const BUTTON_DEFAULTS = {
  fill: "solid",
  bg: "#1d4ed8",
  fg: "#ffffff",
  align: "left",
  size: "normal",
  width: "auto",
} as const;

export const paragraphBlock = z.strictObject({ id: blockId, type: z.literal("paragraph"), text: z.string().max(20_000) });
export const buttonBlock = z.strictObject({
  id: blockId,
  type: z.literal("button"),
  label: z.string().max(120),
  href: z.string().max(2000),
  fill: z.enum(["solid", "outline"]).default(BUTTON_DEFAULTS.fill),
  bg: color.default(BUTTON_DEFAULTS.bg),
  fg: color.default(BUTTON_DEFAULTS.fg),
  align: z.enum(["left", "center", "right"]).default(BUTTON_DEFAULTS.align),
  size: z.enum(["compact", "normal", "large"]).default(BUTTON_DEFAULTS.size),
  width: z.enum(["auto", "full"]).default(BUTTON_DEFAULTS.width),
});
export const composeDocSchema = z.strictObject({
  v: z.literal(DOC_VERSION),
  blocks: z.array(z.discriminatedUnion("type", [paragraphBlock, buttonBlock])).max(400),
});

export type ParagraphBlock = z.infer<typeof paragraphBlock>;
export type ButtonBlock = z.infer<typeof buttonBlock>;
export type ComposeBlock = ParagraphBlock | ButtonBlock;
export type ComposeDoc = z.infer<typeof composeDocSchema>;

/** Un brouillon en texte d'avant devient un document sans perte : un paragraphe par bloc de lignes. */
export function docFromText(text: string, newId: () => string): ComposeDoc {
  const parts = text.replace(/\r\n/g, "\n").split(/\n{2,}/);
  return { v: DOC_VERSION, blocks: parts.map((p) => ({ id: newId(), type: "paragraph" as const, text: p })) };
}

// ── Destination d'un bouton ─────────────────────────────────────────────────────────────────

export type HrefCheck = { ok: true; domain: string } | { ok: false; reason: string };

/** Adresse HTTPS absolue seulement : refuse le vide, le relatif, le mal formé et l'exécutable (javascript:, data:…). */
export function checkHref(href: string): HrefCheck {
  const value = href.trim();
  if (!value) return { ok: false, reason: "Indique l'adresse vers laquelle le bouton mène." };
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

// ── Contrôles avant insertion et avant envoi ──────────────────────────────────────────────────

export type DocIssue = { blockId: string; level: "error" | "warning"; message: string };

export function checkDoc(doc: ComposeDoc): DocIssue[] {
  const issues: DocIssue[] = [];
  for (const b of doc.blocks) {
    if (b.type !== "button") continue;
    if (!b.label.trim()) issues.push({ blockId: b.id, level: "error", message: "Un bouton n'a pas de texte." });
    const href = checkHref(b.href);
    if (!href.ok) issues.push({ blockId: b.id, level: "error", message: `Bouton « ${b.label.trim() || "sans texte"} » : ${href.reason}` });
    else if (isPrivateHref(b.href))
      issues.push({
        blockId: b.id,
        level: "warning",
        message: `Bouton « ${b.label.trim()} » : ce lien semble interne (${href.domain}) ; un destinataire externe ne pourra sans doute pas l'ouvrir.`,
      });
    const { text, background } = buttonColors(b);
    if (contrastRatio(text, background) < 4.5)
      issues.push({ blockId: b.id, level: "warning", message: `Bouton « ${b.label.trim()} » : le texte est peu lisible sur sa couleur.` });
  }
  return issues;
}

// ── Rendus (aperçu et envoi) ──────────────────────────────────────────────────────────────────

const escapeHtml = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

const SIZES = {
  compact: { font: 14, padY: 8, padX: 16 },
  normal: { font: 16, padY: 12, padX: 20 },
  large: { font: 18, padY: 16, padX: 28 },
} as const;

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
  const label = escapeHtml(b.label.trim()).replace(/\n/g, "<br>");
  // Un vrai lien : sans styles il reste un lien souligné qui porte son libellé.
  return `<p style="margin:16px 0;text-align:${b.align}"><a href="${escapeHtml(b.href.trim())}" style="${style}">${label}</a></p>`;
}

function paragraphHtml(p: ParagraphBlock): string {
  if (!p.text.trim()) return "";
  return `<p style="margin:0 0 12px">${escapeHtml(p.text).replace(/\n/g, "<br>")}</p>`;
}

/** Le corps HTML (fragment), sans aucun contrôle d'édition ni métadonnée interne. */
export function renderHtml(doc: ComposeDoc, extra: { quote?: string | null } = {}): string {
  const body = doc.blocks.map((b) => (b.type === "button" ? buttonHtml(b) : paragraphHtml(b))).join("\n");
  const quote = extra.quote
    ? `\n<blockquote style="margin:16px 0 0;padding-left:12px;border-left:2px solid #cccccc;color:#555555">${escapeHtml(extra.quote).replace(/\n/g, "<br>")}</blockquote>`
    : "";
  return `<div style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.5;color:#111111">\n${body}${quote}\n</div>`;
}

/** Le rendu texte de la même révision : un bouton devient « Libellé — https://… », jamais une adresse inventée. */
export function renderText(doc: ComposeDoc, extra: { quote?: string | null } = {}): string {
  const parts = doc.blocks
    .map((b) => (b.type === "button" ? `${b.label.trim().replace(/\s*\n\s*/g, " ")} — ${b.href.trim()}` : b.text.replace(/\s+$/, "")))
    .filter((p) => p.trim().length > 0);
  return [...parts, ...(extra.quote ? [extra.quote] : [])].join("\n\n");
}

export function hasButtons(doc: ComposeDoc | null): boolean {
  return Boolean(doc?.blocks.some((b) => b.type === "button"));
}
