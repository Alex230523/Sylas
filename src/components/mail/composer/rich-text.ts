import { normalizeRuns, type Run } from "@/domains/mail/compose-doc";

/**
 * Le pont entre un bloc modifiable du navigateur (contenteditable) et les passages du document (Communication V7,
 * 11.2). On ne garde du DOM que ce que le document sait dire — gras, italique, souligné, barré, taille, couleur,
 * lien, retour à la ligne — et rien d'autre : un collage depuis une autre application perd ses scripts, ses
 * événements, ses classes et ses balises inconnues. Les positions de sélection se comptent en caractères du texte
 * du bloc, comme dans `compose-doc.ts`.
 */
type Marks = Omit<Run, "text">;

function rgbToHex(value: string): string | undefined {
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  const m = /^rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(v);
  if (!m) return undefined;
  return `#${[m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
}

const BLOCK_TAGS = new Set(["DIV", "P", "LI", "H1", "H2", "H3", "H4", "H5", "H6", "BLOCKQUOTE", "TR", "PRE"]);

function marksOf(el: HTMLElement, inherited: Marks): Marks {
  const m: Marks = { ...inherited };
  const tag = el.tagName;
  if (tag === "STRONG" || tag === "B") m.b = true;
  if (tag === "EM" || tag === "I") m.i = true;
  if (tag === "U" || tag === "INS") m.u = true;
  if (tag === "S" || tag === "STRIKE" || tag === "DEL") m.s = true;
  if (tag === "A") {
    const href = el.getAttribute("href");
    if (href) m.href = href;
  }
  const style = el.style;
  if (style) {
    if (style.fontWeight === "bold" || Number(style.fontWeight) >= 600) m.b = true;
    if (style.fontStyle === "italic") m.i = true;
    if (style.textDecorationLine?.includes("underline") && tag !== "A") m.u = true;
    if (style.textDecorationLine?.includes("line-through")) m.s = true;
    const color = style.color ? rgbToHex(style.color) : undefined;
    // La couleur par défaut d'un lien n'est pas une couleur choisie.
    if (color && !(tag === "A" && color === "#1d4ed8")) m.color = color;
    const size = parseFloat(style.fontSize);
    if (size) m.size = size < 15 ? "small" : size > 16 ? "large" : undefined;
  }
  if (tag === "FONT") {
    const size = Number(el.getAttribute("size"));
    if (size) m.size = size <= 2 ? "small" : size >= 5 ? "large" : undefined;
    const color = el.getAttribute("color");
    if (color && rgbToHex(color)) m.color = rgbToHex(color);
  }
  for (const k of Object.keys(m) as (keyof Marks)[]) if (m[k] === undefined) delete m[k];
  return m;
}

/** Les passages d'un nœud du DOM. Les blocs imbriqués (collage) deviennent des retours à la ligne. */
export function domToRuns(root: Node): Run[] {
  const out: Run[] = [];
  const walk = (node: Node, marks: Marks, first: { value: boolean }) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/\u00a0/g, " ").replace(/\u200b/g, "");
      if (text) out.push({ text, ...marks });
      first.value = false;
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (
      ["SCRIPT", "STYLE", "TEMPLATE", "IFRAME", "OBJECT", "SVG", "IMG", "VIDEO", "AUDIO", "BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(
        el.tagName,
      )
    )
      return;
    if (el.tagName === "BR") {
      out.push({ text: "\n", ...marks });
      return;
    }
    const isBlock = BLOCK_TAGS.has(el.tagName) && el !== root;
    if (isBlock && !first.value && out.length && !out.at(-1)!.text.endsWith("\n")) out.push({ text: "\n", ...marks });
    const inner = marksOf(el, marks);
    for (const child of Array.from(el.childNodes)) walk(child, inner, first);
    if (el.tagName === "TD" || el.tagName === "TH") out.push({ text: " ", ...marks });
  };
  walk(root, {}, { value: true });
  // Un retour à la ligne final que le navigateur ajoute pour garder une ligne vide n'est pas du texte.
  const runs = normalizeRuns(out);
  const last = runs.at(-1);
  if (last && last.text.endsWith("\n") && root instanceof HTMLElement && root.lastChild?.nodeName === "BR") {
    last.text = last.text.slice(0, -1);
    if (!last.text) runs.pop();
  }
  return runs;
}

/** Collage : le HTML d'une autre application nettoyé en passages ; sans HTML, le texte brut. */
export function pastedRuns(data: DataTransfer): Run[] {
  const html = data.getData("text/html");
  if (html) {
    // Sans <body> explicite, l'analyseur jette l'espace du début (« et » collé au mot précédent).
    const doc = new DOMParser().parseFromString(/<body/i.test(html) ? html : `<body>${html}`, "text/html");
    return domToRuns(doc.body);
  }
  const text = data.getData("text/plain");
  return text ? [{ text: text.replace(/\r\n/g, "\n") }] : [];
}

/** Longueur d'un nœud comptée comme `domToRuns` la compte (texte, et un caractère par retour à la ligne). */
function nodeLength(node: Node): number {
  if (node.nodeType === Node.TEXT_NODE) return (node.textContent ?? "").replace(/\u200b/g, "").length;
  if (node.nodeName === "BR") return 1;
  let n = 0;
  for (const child of Array.from(node.childNodes)) n += nodeLength(child);
  return n;
}

/** La sélection courante dans un bloc, en positions de texte ; null si elle est ailleurs. */
export function getSelectionOffsets(el: HTMLElement): { start: number; end: number } | null {
  const sel = window.getSelection();
  if (!sel || sel.rangeCount === 0) return null;
  const range = sel.getRangeAt(0);
  if (!el.contains(range.startContainer) || !el.contains(range.endContainer)) return null;
  const offsetOf = (container: Node, offset: number) => {
    const pre = document.createRange();
    pre.selectNodeContents(el);
    pre.setEnd(container, offset);
    return nodeLength(pre.cloneContents());
  };
  return { start: offsetOf(range.startContainer, range.startOffset), end: offsetOf(range.endContainer, range.endOffset) };
}

/** La plage DOM qui couvre les positions de texte [start, end[ d'un bloc (sélection, soulignements). */
export function rangeAtOffsets(el: HTMLElement, start: number, end = start): Range {
  const locate = (target: number): [Node, number] => {
    let remaining = target;
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT);
    let node: Node | null = walker.currentNode;
    while ((node = walker.nextNode())) {
      if (node.nodeType === Node.TEXT_NODE) {
        const len = (node.textContent ?? "").length;
        if (remaining <= len) return [node, remaining];
        remaining -= len;
      } else if (node.nodeName === "BR") {
        if (remaining === 0) return [node.parentNode!, Array.from(node.parentNode!.childNodes).indexOf(node as ChildNode)];
        remaining -= 1;
      }
    }
    return [el, el.childNodes.length];
  };
  const range = document.createRange();
  const [a, ao] = locate(start);
  const [b, bo] = locate(end);
  range.setStart(a, ao);
  range.setEnd(b, bo);
  return range;
}

/** Place la sélection aux positions de texte données (après un nouveau rendu du bloc). */
export function setSelectionOffsets(el: HTMLElement, start: number, end = start) {
  const sel = window.getSelection();
  if (!sel) return;
  sel.removeAllRanges();
  sel.addRange(rangeAtOffsets(el, start, end));
}
