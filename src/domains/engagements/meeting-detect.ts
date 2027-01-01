import { localDate } from "../../lib/time";
import { foldText } from "../tasks/quick-add";
import { changeIn, CLOCK, clocks, DATED, whenOf } from "./detect";

/**
 * Repérer un rendez-vous dans une phrase d'une conversation (31/12/2026, maquette « À valider · Messages »,
 * nouveauté 1) : un jour précis ET une heure. Des règles, sans IA ; ce qui est repéré est une proposition
 * qu'Alex ajoute ou ignore, jamais un événement créé tout seul. Pur.
 */
export type MeetingSignal = { date: string; time: string; title: string };

const FILLER =
  /^(?:(?:ok|oui|super|parfait|top|alors|donc|du coup|et|bon|salut|hello|coucou|bonjour)[\s,!.]+)+|^(?:on se (?:voit|retrouve|dit)|rendez-vous|rdv|ca te va|je (?:passe|viens|serai la)|c'est)\b[\s,:]*/;
const EDGES = /^[\s,;:.!?–—-]+|[\s,;:.!?–—-]+$/g;
const DANGLING = /(?:^|\s)(?:a|au|le|la|pour|vers|des|de|du|et|ce|cet|cette)$/;

/** Le titre : la phrase sans son jour, son heure ni ses mots d'attaque. Vide quand il ne reste rien à dire. */
function titleOf(sentence: string): string {
  // foldText garde la place de chaque lettre : on efface dans la phrase d'origine ce qu'on a lu dans la version pliée.
  const folded = foldText(sentence);
  const blank = [...folded.matchAll(CLOCK)].map((m) => [m.index, m.index + m[0].length] as const);
  const dated = DATED.exec(folded);
  if (dated) {
    // « le 23 », « mercredi 23 » : le chiffre du jour part avec son nom.
    const tail = /^\s+\d{1,2}\b(?!\s?(?:h|:))/.exec(folded.slice(dated.index + dated[0].length));
    blank.push([dated.index, dated.index + dated[0].length + (tail?.[0].length ?? 0)]);
  }
  let text = [...sentence].map((c, i) => (blank.some(([from, to]) => i >= from && i < to) ? " " : c)).join("");
  for (let pass = 0; pass < 4; pass += 1) {
    text = text.replace(/\s+/g, " ").replace(EDGES, "");
    const lead = FILLER.exec(foldText(text));
    if (lead) text = text.slice(lead[0].length);
    const end = DANGLING.exec(foldText(text));
    if (end) text = text.slice(0, end.index);
  }
  text = text.replace(/\s+/g, " ").replace(EDGES, "");
  return text.length >= 3 ? (text.charAt(0).toUpperCase() + text.slice(1)).slice(0, 80) : "";
}

export function meetingIn(sentence: string, at: Date): MeetingSignal | null {
  // Un changement d'un rendez-vous existant a déjà son écran (Promesses et changements).
  // Une simple proposition (« on pourrait se voir à 10 h ? ») ne déplace rien : elle reste candidate.
  if (changeIn(sentence, at)?.moves) return null;
  const when = whenOf(sentence, at);
  const time = clocks(sentence).fresh;
  if (!when.date || !time || when.date < localDate(at)) return null;
  return { date: when.date, time, title: titleOf(sentence) };
}
