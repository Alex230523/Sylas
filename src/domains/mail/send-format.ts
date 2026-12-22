import { isTextBlock, type ComposeDoc } from "./compose-doc";

/**
 * La voie d'envoi d'un compte (Communication V7, 11.2) : Gmail (MIME multipart/alternative) et Microsoft Graph
 * (corps HTML) savent envoyer le HTML. Un compte réglé en « texte seul » (`config.sendFormat = "text"`), ou un
 * futur type de compte sans HTML, n'envoie que la version texte : l'écran montre alors l'aperçu dégradé et demande
 * de continuer ou de changer de compte, et le serveur refuse l'envoi sans cet accord. Fichier pur.
 */
export type SendFormat = "html" | "text";

export function sendFormatOf(kind: string, config: { sendFormat?: unknown } | null | undefined): SendFormat {
  if (config?.sendFormat === "text") return "text";
  return kind === "gmail" || kind === "outlook-graph" ? "html" : "text";
}

/** Ce qu'un envoi en texte seul change au document, dit en clair ; vide s'il n'y a rien à perdre. */
export function textOnlyLosses(doc: ComposeDoc): string[] {
  const out: string[] = [];
  const buttons = doc.blocks.filter((b) => b.type === "button").length;
  if (buttons) out.push(`${buttons === 1 ? "Le bouton devient" : `Les ${buttons} boutons deviennent`} « Libellé — adresse ».`);
  const runs = doc.blocks.flatMap((b) => (isTextBlock(b) ? b.runs : []));
  if (runs.some((r) => r.href !== undefined)) out.push("Les liens deviennent « texte (adresse) ».");
  if (runs.some((r) => r.b || r.i || r.u || r.s || r.color || r.size))
    out.push("Gras, italique, souligné, barré, tailles et couleurs disparaissent.");
  if (
    doc.blocks.some(
      (b) => b.type === "heading" || ("align" in b && b.align && b.align !== "left" && b.type !== "button" && b.type !== "image"),
    )
  )
    out.push("Titres et alignements deviennent du texte simple.");
  if (doc.blocks.some((b) => b.type === "table")) out.push("Les tableaux deviennent des lignes « a | b ».");
  if (doc.blocks.some((b) => b.type === "image")) out.push("Les images partent en pièces jointes, signalées dans le texte.");
  if (doc.blocks.some((b) => b.type === "callout" || b.type === "quote" || b.type === "divider"))
    out.push("Encadrés, citations et séparateurs deviennent du texte.");
  return out;
}
