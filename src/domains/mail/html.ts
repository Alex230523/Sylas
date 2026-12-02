import sanitizeHtml from "sanitize-html";
import { Parser } from "htmlparser2";

/**
 * HTML des mails : nettoyage pour l'affichage, conversion en texte pour la
 * recherche et l'IA.
 *
 * Affichage (ADR 0018) : le HTML d'un mail vient de n'importe qui. Il est
 * 1. nettoyé (liste blanche de balises et d'attributs, sanitize-html) ;
 * 2. affiché dans un cadre isolé (iframe `sandbox` sans scripts) avec une
 *    politique de sécurité (CSP) qui bloque tout chargement extérieur : les
 *    images distantes (pixels espions) ne se chargent que si Alex le demande.
 */
const ALLOWED_TAGS = [
  "a",
  "abbr",
  "b",
  "blockquote",
  "br",
  "caption",
  "center",
  "code",
  "col",
  "colgroup",
  "div",
  "em",
  "font",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "hr",
  "i",
  "img",
  "li",
  "ol",
  "p",
  "pre",
  "s",
  "small",
  "span",
  "strike",
  "strong",
  "sub",
  "sup",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "u",
  "ul",
];

export function sanitizeMailHtml(html: string): string {
  return sanitizeHtml(html, {
    allowedTags: ALLOWED_TAGS,
    allowedAttributes: {
      "*": [
        "style",
        "align",
        "valign",
        "width",
        "height",
        "bgcolor",
        "color",
        "dir",
        "title",
        "colspan",
        "rowspan",
        "border",
        "cellpadding",
        "cellspacing",
      ],
      a: ["href", "name", "target", "rel"],
      img: ["src", "alt", "width", "height"],
      font: ["face", "size", "color"],
    },
    allowedSchemes: ["http", "https", "mailto", "tel"],
    allowedSchemesByTag: { img: ["http", "https", "data", "cid"] },
    allowProtocolRelative: false,
    // Les liens s'ouvrent dans un nouvel onglet, sans transmettre l'adresse de SYLAS.
    transformTags: {
      a: (tagName, attribs) => ({ tagName, attribs: { ...attribs, target: "_blank", rel: "noopener noreferrer nofollow" } }),
    },
    // Contenu des balises retirées (script, style…) supprimé avec elles.
    nonTextTags: ["script", "style", "textarea", "option", "noscript", "title", "head", "template", "iframe", "object", "svg", "math"],
  });
}

/**
 * Page complète pour l'iframe d'affichage (attribut srcdoc). La CSP interdit
 * tout sauf les styles en ligne et les images intégrées ; `allowRemoteImages`
 * autorise en plus les images https (choix d'Alex, mail par mail).
 */
export function mailDocument(sanitizedHtml: string, options: { allowRemoteImages: boolean }): string {
  const images = options.allowRemoteImages ? "data: https:" : "data:";
  return [
    "<!doctype html>",
    '<html lang="fr"><head><meta charset="utf-8">',
    `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${images}; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'">`,
    '<meta name="referrer" content="no-referrer">',
    "<style>html{background:#fff;color:#111;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif}body{margin:16px;overflow-wrap:anywhere}img{max-width:100%;height:auto}table{max-width:100%}a{color:#0b57d0}</style>",
    "</head><body>",
    sanitizedHtml,
    "</body></html>",
  ].join("");
}

const BLOCK = new Set([
  "address",
  "article",
  "blockquote",
  "br",
  "dd",
  "div",
  "dl",
  "dt",
  "footer",
  "h1",
  "h2",
  "h3",
  "h4",
  "h5",
  "h6",
  "header",
  "hr",
  "li",
  "ol",
  "p",
  "pre",
  "section",
  "table",
  "tbody",
  "td",
  "tfoot",
  "th",
  "thead",
  "tr",
  "ul",
]);
const SKIP = new Set(["script", "style", "head", "title", "noscript", "template", "svg"]);

/** Texte lisible d'un HTML (recherche, IA) : blocs sur des lignes, entités décodées, blancs réduits. */
export function htmlToText(html: string): string {
  const out: string[] = [];
  let skipping = 0;
  const parser = new Parser(
    {
      onopentag(name) {
        if (SKIP.has(name)) skipping++;
        else if (BLOCK.has(name)) out.push("\n");
        if (name === "li" && !skipping) out.push("• ");
      },
      ontext(text) {
        if (!skipping) out.push(text);
      },
      onclosetag(name) {
        if (SKIP.has(name)) skipping = Math.max(0, skipping - 1);
        else if (BLOCK.has(name)) out.push("\n");
        else if (name === "td" || name === "th") out.push(" ");
      },
    },
    { decodeEntities: true, lowerCaseTags: true },
  );
  parser.write(html);
  parser.end();
  return normalizeWhitespace(out.join(""));
}

/** Réduit les blancs : espaces multiples, lignes vides en série (3 retours au plus). */
export function normalizeWhitespace(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[ \t\f\v\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/**
 * Retire d'un texte la citation du message précédent (« Le … a écrit : » et
 * lignes « > »), pour n'envoyer à l'IA que ce qui est nouveau.
 */
export function stripQuotedReply(text: string): string {
  const lines = text.split("\n");
  const cut = lines.findIndex(
    (line, i) =>
      /^(le|on|am|op)\s.{4,200}(a écrit|wrote|schrieb|schreef)\s*:\s*$/i.test(line.trim()) ||
      /^-{2,}\s*(message d'origine|original message|ursprüngliche nachricht|oorspronkelijk bericht)\s*-{2,}$/i.test(line.trim()) ||
      (/^(de|from)\s*:/i.test(line.trim()) && /^(envoyé|sent|date)\s*:/i.test(lines[i + 1]?.trim() ?? "")),
  );
  const kept = (cut > 0 ? lines.slice(0, cut) : lines).filter((line) => !line.trimStart().startsWith(">"));
  return normalizeWhitespace(kept.join("\n"));
}
