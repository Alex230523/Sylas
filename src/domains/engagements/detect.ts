import { localDate, weekdayOf } from "../../lib/time";
import { foldText, parseQuickAdd } from "../tasks/quick-add";

/**
 * Repérer, dans un mail ou un message, une promesse, un changement de programme ou une décision (Communication V7,
 * MSG9, étape 12C). Des règles sur des phrases, en français surtout (quelques formes anglaises et néerlandaises), sans
 * IA : ce qui est repéré est une proposition, jamais un fait. Pur.
 */

// ── Phrases et dates ────────────────────────────────────────────────────

export function sentences(text: string): string[] {
  return text
    .split(/\n+|(?<=[.!?…])\s+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 6 && s.length <= 300)
    .slice(0, 60);
}

const DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const VAGUE =
  /\b(?:semaine prochaine|mois prochain|fin du mois|debut du mois|fin de (?:la )?semaine|ce week-?end|le week-?end prochain|bientot|des que possible|dans la semaine)\b/;
export const DATED =
  /\b(?:aujourd'hui|ce soir|ce matin|cet apres-midi|demain|dans \d+ (?:jours?|semaines?)|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|\d{1,2}\/\d{1,2}|(?:1er|\d{1,2}) (?:janvier|fevrier|mars|avril|mai|juin|juillet|aout|septembre|octobre|novembre|decembre))\b/;

export type When = { date: string | null; vague: string | null };

/** Le jour que dit une phrase, lu depuis le jour où elle a été écrite. Un jour ambigu reste en toutes lettres. */
export function whenOf(sentence: string, at: Date): When {
  const folded = foldText(sentence);
  const vague = VAGUE.exec(folded);
  if (vague) return { date: null, vague: vague[0] };
  const dated = DATED.exec(folded);
  if (!dated) return { date: null, vague: null };
  const today = localDate(at);
  // « Vendredi » écrit un vendredi : aujourd'hui ou dans huit jours ? On ne tranche pas.
  if (DAYS[weekdayOf(today)] === dated[0]) return { date: null, vague: dated[0] };
  const due = /^ce (?:matin|soir)|^cet/.test(dated[0]) ? today : parseQuickAdd(dated[0], { today }).dueOn;
  return { date: due ?? null, vague: due ? null : dated[0] };
}

const STOP = new Set(
  (
    "avec pour dans sans plus cela cette votre notre leur leurs vous nous elle elles ils sont etre avoir fait faire faut tout tous toute toutes " +
    "bien merci bonjour salut hello donc alors aussi encore apres avant entre vers chez parce comme quand mais tres deja juste voila voici " +
    "demain aujourd'hui matin soir midi semaine prochaine prochain mois jour jours heure heures fin debut " +
    "lundi mardi mercredi jeudi vendredi samedi dimanche janvier fevrier mars avril juin juillet aout septembre octobre novembre decembre " +
    "envoie envoyer enverrai envoye envoi transmets promis promets occupe charge ferai vais finalement plutot lieu change changement changer " +
    "deplace deplacer decale reporte annule annulee annuler confirme confirmer confirmee decide decision propose proposition pourrait " +
    "part prend garde maintenu peut-etre cet ces ses mes tes nos vos des les une que qui quoi est ont pas bon oui non"
  ).split(" "),
);

/** Les mots qui portent le sujet d'une phrase, pour rapprocher deux façons de dire la même chose. */
export function topicWords(text: string): string[] {
  return [
    ...new Set(
      foldText(text)
        .split(/[^\p{L}\p{N}'-]+/u)
        .map((w) => w.replace(/^(?:[ldjtmsnc]|qu)'/, "").replace(/s$/, ""))
        .filter((w) => w.length >= 4 && !STOP.has(w) && !STOP.has(`${w}s`)),
    ),
  ].slice(0, 20);
}

export const commonWords = (a: readonly string[], b: readonly string[]) => a.filter((w) => b.includes(w));

// ── Promesses ───────────────────────────────────────────────────────────

const NEGATED = /\b(?:je|i) (?:ne |n'|don't|won't)|\bik (?:zal|kan) (?:niet|geen)\b/;
const HEDGED =
  /\b(?:peut-etre|essaye?r?|essaierai|j'aimerais|je (?:pourrais|devrais|voudrais)|si (?:tu|vous|je|j'|jamais|possible)|eventuellement|on verra|je verrai|maybe|might|misschien)\b|\?\s*$/;
// Une action tournée vers quelqu'un ou vers une chose nommée : « je t'envoie… », « je m'en occupe », « je ferai… ».
const PROMISES: RegExp[] = [
  /\bje (?:te |t'|vous |lui |leur )(?:le |la |les |l'|en )?(?:r?envoie|fais|transmets|prepare|apporte|ramene|rapporte|rends|rembourse|rappelle|confirme|depose|partage|recontacte|reviens|tiens au courant|dis (?:ca|quoi)|donne|passe|redis)\b/,
  /\bje (?:m'en (?:occupe|charge)|reviens vers (?:toi|vous)|le fais|la fais|les fais|l'envoie|les envoie)\b/,
  /\b(?:je|j')\s?(?:(?:te |t'|vous |lui |leur |le |la |les |l'|y |en |m'en )*)(?!serai|aurai|pourrai|devrai|saurai|verrai|voudrai|essaierai|irai\b)[a-z]{2,}rai\b/,
  /\bje vais (?:(?:te |t'|vous |lui |leur |le |la |les |l'|m'en )*)(?:r?envoyer|faire|preparer|appeler|rappeler|transmettre|apporter|reserver|payer|rembourser|deposer|demander|verifier|corriger|rediger|ecrire|contacter|occuper|charger|partager|acheter|signer|regler|imprimer)\b/,
  /\b(?:c'est promis|je (?:te |vous |le )?promets|compte sur moi|comptez sur moi|(?:tu|vous) (?:l'|les |le |la )(?:auras|aurez|recevras|recevrez))\b/,
  /\bi(?:'ll| will) (?!be\b|have\b|see\b|think\b|try\b|not\b)[a-z]{3,}/,
  /\bik (?:zal|stuur|bezorg|bel|regel|breng|maak)\b/,
];

export type PromiseSignal = {
  kind: "engagement" | "suggestion";
  text: string;
  dueOn: string | null;
  vague: string | null;
  words: string[];
};

/** Les engagements écrits à la première personne ; « peut-être », « si… » ou une question n'en font qu'une suggestion. */
export function promisesIn(text: string, at: Date): PromiseSignal[] {
  const out: PromiseSignal[] = [];
  for (const s of sentences(text)) {
    const folded = foldText(s);
    if (NEGATED.test(folded) || !PROMISES.some((p) => p.test(folded))) continue;
    const when = whenOf(s, at);
    out.push({
      kind: HEDGED.test(folded) ? "suggestion" : "engagement",
      text: s,
      dueOn: when.date,
      vague: when.vague,
      words: topicWords(s),
    });
  }
  return out.slice(0, 5);
}

/** Deux phrases disent-elles la même promesse ? Au moins deux mots de sujet communs, ou le seul mot de l'une des deux. */
export function samePromise(a: readonly string[], b: readonly string[]): boolean {
  const common = commonWords(a, b).length;
  return common >= 2 || (common === 1 && Math.min(a.length, b.length) === 1);
}

const DONE =
  /\b(?:c'est (?:fait|envoye|parti|regle|paye|en ordre)|voila|voici|ci-joint|(?:je (?:te |t'|vous |lui |leur )?(?:l'|les )?ai|j'ai) (?:bien )?(?:envoye|fait|transmis|prepare|apporte|rendu|rembourse|depose|partage|reserve|paye|verifie|regle|imprime|signe)|attached|done|bijgevoegd)/;

/** Un message qui dit que c'est fait ; `words` vide : il ne dit pas quoi. */
export function doneIn(text: string): { text: string; words: string[] } | null {
  const hit = sentences(text.length < 6 ? `${text}      ` : text).find((s) => DONE.test(foldText(s)) && !/\?\s*$/.test(s));
  return hit ? { text: hit, words: topicWords(hit) } : null;
}

// ── Changements de programme ────────────────────────────────────────────

const CANCEL = /\b(?:annul(?:e|ee|es|ees|ation|ons)|n'aura pas lieu|n'a (?:plus|pas) lieu|tombe a l'eau|cancell?ed|afgelast)\b/;
const NOT_CANCEL = /\b(?:n'est pas annul|pas annul|n'annul(?:e|ons|ez) pas)/;
const KEEP =
  /\b(?:(?:c'est |est |reste )?maintenue?|on (?:garde|reste (?:a|au|dans|sur))|ca ne change pas|(?:rien|plus) (?:ne )?change|comme prevu|oublie(?:z)? (?:le|la|ce|mon) (?:changement|message))\b/;
const MOVE =
  /\b(?:deplace\w*|decal\w*|report\w*|avance\w*|change(?:e|ent|ment|ments|ons)?|plutot|au lieu de|finalement|nouvel(?:le)? (?:salle|adresse|heure|horaire|date|lieu)|passe (?:a|au|de)|moved|verplaatst)\b/;
const PROPOSAL = /\?\s*$|\b(?:on pourrait|je propose|proposition|proposons|peut-etre|si possible|et si|ca (?:te|vous) va|serait-il)\b/;
const FIRM = /\b(?:c'est (?:decide|confirme|valide|officiel|sur)|confirme|definitif|definitivement|on (?:part|prend))\b/;
export const CLOCK = /\b([01]?\d|2[0-3])\s?(?:h|:)\s?([0-5]\d)?\b/g;
const PLACE =
  /\b(?:salle|hall|local|locaux|gymnase|terrain|stade|cafe|restaurant|bureau|centre|complexe|rue|avenue|boulevard|place|auditoire|sportcentrum)\b[^,.;:!?\n()]{0,50}/i;

export type Stage = "proposition" | "rectification" | "decision";
export type ChangeSignal = {
  text: string;
  stage: Stage;
  cancelled: boolean;
  /** « Finalement on garde la salle » : ce qui avait été annoncé avant ne tient plus. */
  withdrawn: boolean;
  /** La phrase parle bien d'un changement (« déplacé », « au lieu de ») et pas d'une simple proposition de rendez-vous. */
  moves: boolean;
  /** Le jour cité ; à l'appelant de dire si c'est celui de l'événement ou un nouveau jour. */
  date: string | null;
  vague: string | null;
  time: string | null;
  oldTime: string | null;
  place: string | null;
  words: string[];
};

export function clocks(sentence: string) {
  const folded = foldText(sentence);
  let fresh: string | null = null;
  let old: string | null = null;
  const all = [...folded.matchAll(CLOCK)].filter((m) => m[0].includes("h") || m[2]);
  const say = (m: RegExpMatchArray) => `${m[1]!.padStart(2, "0")}:${m[2] ?? "00"}`;
  for (const m of all) {
    const before = folded.slice(Math.max(0, m.index - 16), m.index);
    const replaced = /(?:au lieu de|et (?:non )?pas|plus a|remplace) *(?:a )?$/.test(before);
    // « de 10 h à 11 h » : l'ancienne puis la nouvelle.
    const range = /\bde $/.test(before) && all.length > 1 && m === all[0];
    if (replaced || range) old = say(m);
    else fresh ??= say(m);
  }
  return { fresh, old };
}

export function placeOf(sentence: string): string | null {
  // foldText garde la place de chaque lettre : l'extrait se lit dans la phrase d'origine.
  const folded = foldText(sentence).replace(/(?:au lieu de|et non)[^,.;!?]*/g, (m) => " ".repeat(m.length));
  const m = PLACE.exec(folded);
  if (!m) return null;
  const cut = m[0].split(
    /\s+(?:a (?:\d|midi|change|ete)|au lieu|demain|aujourd|ce soir|lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche|pour|car|est|sera|n'est|et|pas|a la place|plutot|si|qui|le \d)/,
  )[0]!;
  const place = sentence
    .slice(m.index, m.index + cut.length)
    .trim()
    .replace(/[\s-]+$/, "");
  // « La salle a changé » ne dit pas laquelle.
  return /\s/.test(place) ? place.charAt(0).toUpperCase() + place.slice(1) : null;
}

/** Ce qu'un message dit d'un changement : un mot de changement ET une valeur, une annulation, ou un retour en arrière. */
export function changeIn(text: string, at: Date): ChangeSignal | null {
  for (const s of sentences(text)) {
    const folded = foldText(s);
    const cancelled = CANCEL.test(folded) && !NOT_CANCEL.test(folded);
    const withdrawn = !cancelled && (KEEP.test(folded) || NOT_CANCEL.test(folded));
    if (!cancelled && !withdrawn && !MOVE.test(folded) && !PROPOSAL.test(folded)) continue;
    const { fresh, old } = clocks(s);
    const when = whenOf(s, at);
    const place = withdrawn ? null : placeOf(s);
    // Une proposition sans mot de changement (« on pourrait se voir à 10 h ? ») ne déplace rien : l'appelant la rapproche d'un événement.
    if (!cancelled && !withdrawn && !fresh && !place && !when.date) continue;
    return {
      text: s,
      stage: PROPOSAL.test(folded) ? "proposition" : FIRM.test(folded) ? "decision" : "rectification",
      cancelled,
      withdrawn,
      moves: cancelled || withdrawn || MOVE.test(folded),
      date: when.date,
      vague: when.vague,
      time: cancelled || withdrawn ? null : fresh,
      oldTime: old,
      place,
      words: topicWords(s),
    };
  }
  return null;
}

// ── Décisions ───────────────────────────────────────────────────────────

export const DECISION_STATES = ["proposition", "confirmee", "remplacee", "annulee"] as const;
export type DecisionState = (typeof DECISION_STATES)[number];

const DECIDED =
  /\b(?:c'est (?:decide|valide|acte|vote|adopte)|(?:c'est|decision) confirmee?|on (?:a |est )?(?:decide|valide|acte|d'accord (?:pour|sur))|on part (?:sur|avec)|on prend|decision prise|decision ?:|adoptee? a|approuvee?|we (?:decided|agreed))\b/;
const DROPPED =
  /\b(?:(?:on|nous) (?:annule|abandonne|laisse tomber)|(?:decision|proposition|projet) (?:annulee?|abandonnee?)|n'est plus valable|on ne (?:fait|prend|part) (?:plus|pas)|finalement (?:non|pas))\b/;
const PROPOSED = /\b(?:je propose|proposition|proposons|on pourrait|et si on|que (?:diriez-vous|dirais-tu)|sondage|votez|vote pour)\b/;
const REPLACES = /\b(?:finalement|plutot|au lieu de|a la place|remplace|nouvelle decision|correction)\b/;

export type DecisionEntry = { id: string; author: string | null; at: Date; text: string };
export type Decision = {
  entryId: string;
  author: string | null;
  at: Date;
  text: string;
  state: DecisionState;
  /** Le message qui l'a remplacée ou annulée. */
  endedBy: string | null;
  /** Une autre décision encore confirmée parle du même sujet sans dire qu'elle la remplace. */
  conflict: boolean;
  /** L'état a été corrigé à la main. */
  corrected: boolean;
};

/**
 * L'historique des décisions d'une conversation, du plus ancien au plus récent. Une question, un sondage, un « ok » ou
 * un emoji ne confirment rien. `marks` : les corrections d'Alex (`null` : « ce n'est pas une décision »).
 */
export function decisionsOf(entries: readonly DecisionEntry[], marks: ReadonlyMap<string, DecisionState | null> = new Map()): Decision[] {
  const out: (Decision & { words: string[]; replaces: boolean })[] = [];
  for (const e of entries) {
    const mark = marks.get(e.id);
    if (mark === null) continue;
    const hit = sentences(e.text)
      .map((s) => ({ s, folded: foldText(s) }))
      .find(({ folded }) => DROPPED.test(folded) || DECIDED.test(folded) || PROPOSED.test(folded));
    if (!hit) continue;
    const { s, folded } = hit;
    const words = topicWords(s);
    const question = /\?\s*$/.test(s);
    const dropped = DROPPED.test(folded) && !question && !DECIDED.test(folded);
    const confirmed = !question && !PROPOSED.test(folded) && DECIDED.test(folded);
    const earlier = out.findLast((d) => (d.state === "confirmee" || d.state === "proposition") && commonWords(d.words, words).length > 0);
    if (dropped) {
      // Une annulation dont on ne sait pas ce qu'elle annule reste visible, sans toucher aux autres.
      if (earlier && !earlier.corrected) Object.assign(earlier, { state: "annulee", endedBy: e.id });
      else if (!earlier) out.push({ ...base(e, s), state: "annulee", words, replaces: false });
      continue;
    }
    const state: DecisionState = mark ?? (confirmed ? "confirmee" : "proposition");
    const replaces = REPLACES.test(folded);
    if (state === "confirmee" && earlier && !earlier.corrected && (replaces || earlier.state === "proposition"))
      Object.assign(earlier, { state: "remplacee", endedBy: e.id });
    out.push({ ...base(e, s), state, corrected: mark !== undefined, words, replaces });
  }
  const confirmed = out.filter((d) => d.state === "confirmee");
  for (const d of confirmed) d.conflict = confirmed.some((o) => o !== d && commonWords(o.words, d.words).length > 0 && o.text !== d.text);
  return out.map(({ words: _w, replaces: _r, ...d }) => d);
}

const base = (e: DecisionEntry, text: string) => ({
  entryId: e.id,
  author: e.author,
  at: e.at,
  text,
  endedBy: null,
  conflict: false,
  corrected: false,
});
