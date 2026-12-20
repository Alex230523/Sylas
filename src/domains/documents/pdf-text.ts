import { getDocumentProxy } from "unpdf";

/**
 * Texte d'un PDF, lu sur la machine de SYLAS (unpdf, sans réseau). C'est ce
 * texte, et non le fichier, qui part chez Claude : il passe ainsi par le
 * masquage des numéros sensibles (src/ai/redact.ts), ce qu'un fichier envoyé
 * tel quel ne permettrait pas. Un scan sans couche texte rend un texte vide.
 */
export const MAX_PDF_PAGES = 60;

export async function pdfText(bytes: Uint8Array): Promise<{ pages: number; text: string }> {
  const { pages, texts } = await pdfPages(bytes);
  return { pages, text: texts.join("\n\n").trim() };
}

/**
 * Le texte page par page (plan unique 37 : une valeur lue renvoie à sa page).
 * `pages` compte toutes les pages du fichier ; `texts` s'arrête à MAX_PDF_PAGES.
 */
export async function pdfPages(bytes: Uint8Array): Promise<{ pages: number; texts: string[] }> {
  // unpdf garde une référence au tableau : une copie évite qu'il touche le fichier déchiffré.
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const pages = Math.min(pdf.numPages, MAX_PDF_PAGES);
    const texts: string[] = [];
    for (let n = 1; n <= pages; n++) {
      const page = await pdf.getPage(n);
      const content = await page.getTextContent();
      texts.push(
        content.items
          .map((i) => ("str" in i ? `${i.str}${i.hasEOL ? "\n" : " "}` : ""))
          .join("")
          .replace(/[ \t]+\n/g, "\n")
          .trim(),
      );
    }
    return { pages: pdf.numPages, texts };
  } finally {
    await pdf.cleanup();
  }
}
