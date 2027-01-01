/**
 * Le texte lisible d'un message. Certaines plateformes (LinkedIn par Beeper, un texte collé depuis un mail)
 * livrent des retours à la ligne en HTML : « Bonjour,<br><br>J'espère… ». Affichés tels quels, ils polluent la
 * lecture, le brouillon, la traduction et le résumé.
 *
 * On ne touche qu'aux marques de mise en page sans ambiguïté : `<br>`, les paragraphes, un lien `<a href="https…">`
 * (il redevient son adresse, que l'écran rend cliquable) et les quelques entités courantes. Toute autre balise
 * reste écrite telle quelle : un message qui parle de code doit rester lisible.
 * Pur et idempotent : appliqué à l'arrivée d'un message comme à la lecture (les messages déjà reçus en profitent).
 */
const BREAK = /<br\s*\/?>/gi;
const PARAGRAPH_END = /<\/(?:p|div)>\s*/gi;
const PARAGRAPH_START = /<(?:p|div)(?:\s[^<>]*)?>/gi;
const HAS_MARKUP = /<br\s*\/?>|<\/(?:p|div)>|<a\s[^<>]*href=/i;
/** Un lien écrit en HTML (un reel Instagram partagé arrive ainsi) : `<a href="https://…" …>texte</a>`. */
const ANCHOR = /<a\s[^<>]*?href=(["'])(https?:\/\/[^"'<>\s]+)\1[^<>]*>([\s\S]*?)<\/a>/gi;
const ENTITIES: Record<string, string> = {
  "&nbsp;": " ",
  "&amp;": "&",
  "&lt;": "<",
  "&gt;": ">",
  "&quot;": '"',
  "&#39;": "'",
  "&apos;": "'",
};
const ENTITY = /&(?:nbsp|amp|lt|gt|quot|apos|#39);/g;

/**
 * Un libellé sans aucune balise. On recommence tant qu'il en reste : « <scr<b>ipt> » redevient « <script> » après
 * un seul passage. Les chevrons isolés qui restent s'en vont aussi.
 */
function withoutTags(label: string): string {
  let text = label;
  let before: string;
  do {
    before = text;
    text = text.replace(/<[^<>]*>/g, "");
  } while (text !== before);
  return text.replace(/[<>]/g, "");
}

export function plainMessageText(text: string): string {
  // L'immense majorité des messages n'a aucune marque : on ne les retouche pas.
  if (!HAS_MARKUP.test(text)) return text;
  return (
    text
      // Le texte du lien quand il dit autre chose que l'adresse ; sinon l'adresse seule, une fois.
      .replace(ANCHOR, (_all, _quote, url: string, label: string) => {
        const shown = withoutTags(label).trim();
        return !shown || shown === url || url.startsWith(shown.replace(/…$/, "")) || shown.startsWith("http") ? url : `${shown} (${url})`;
      })
      .replace(BREAK, "\n")
      .replace(PARAGRAPH_END, "\n\n")
      .replace(PARAGRAPH_START, "")
      // Les entités ne se décodent que dans un texte qui portait du HTML : « R&amp;D » tapé à la main reste tel quel.
      .replace(ENTITY, (entity) => ENTITIES[entity] ?? entity)
      .replace(/[ \t]+\n/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}

/**
 * Le contenu déchiffré d'un message, son texte nettoyé. À utiliser partout où un texte de message est relu pour
 * être montré, résumé ou traduit : `parseEntry(decryptField(…)) as { text: string }`.
 */
export function parseEntry(json: string): unknown {
  const content: unknown = JSON.parse(json);
  if (typeof content === "object" && content !== null && "text" in content && typeof content.text === "string") {
    return { ...content, text: plainMessageText(content.text) };
  }
  return content;
}
