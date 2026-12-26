import { localDate } from "../../lib/time";
import { foldText } from "../tasks/quick-add";
import {
  changeIn,
  clocks,
  commonWords,
  decisionsOf,
  placeOf,
  sentences,
  topicWords,
  whenOf,
  type DecisionState,
  type Stage,
} from "./detect";

/**
 * Ce qu'il faut retenir d'une suite de messages (Communication V7, MSG6, étape 17A) : demandes, changements, décisions et
 * dates, chacun avec la phrase et le message d'où il vient. Des règles, sans IA : une lecture, jamais un fait enregistré.
 * Le résumé et « Rattraper cette conversation » lisent la même chose ici. Pur.
 */
export type PointEntry = {
  id: string;
  author: string | null;
  mine: boolean;
  at: Date;
  text: string;
  /** Le message auquel celui-ci répond, dans cette conversation. */
  replyTo?: string | null;
  /** Hors de la période : sert à comprendre (« 10 h » avant « plutôt 11 h »), n'est pas montré. */
  context?: boolean;
};
type Source = { entryId: string; author: string | null; at: Date; text: string };
export type Demand = Source & {
  /** « groupe » : posée à tous. Une demande adressée à quelqu'un d'autre n'est pas retenue. */
  to: "toi" | "groupe";
  date: string | null;
  vague: string | null;
  /** « a-verifier » : tu as écrit ensuite dans le groupe, sans citer cette demande. */
  state: "attend" | "repondu" | "a-verifier";
};
export type Shift = Source & {
  what: "heure" | "lieu" | "jour" | "annulation" | "maintien";
  from: string | null;
  to: string | null;
  /** Le message qui donnait l'ancienne valeur. */
  fromEntryId: string | null;
  stage: Stage;
  /** « L'heure est passée de 10 h à 11 h. » */
  summary: string;
};
export type DatedLine = Source & { date: string | null; vague: string | null };
export type Points = { demands: Demand[]; changes: Shift[]; decisions: Source[]; dates: DatedLine[] };

const DAY = 86_400_000;
/** Au-delà, « plutôt 11 h » ne corrige plus la même chose. */
const FOLLOW_DAYS = 7;

// ── Demandes ────────────────────────────────────────────────────────────

/** SYLAS n'a qu'un propriétaire. */
const ME = /(?:^|[^\p{L}])@?(?:alex|alexandre)(?![\p{L}])/u;
const REQUEST =
  /\b(?:peux-tu|pourrais-tu|pouvez-vous|pourriez-vous|merci de (?:me |nous |bien vouloir )?[a-z]{3,}(?:er|ir|re)\b|n'oublie(?:z)? pas|il fau(?:t|drait) que (?:tu|vous)|j'attends (?:ta|ton|tes|votre|vos)|(?:dis|envoie|confirme|rappelle|reponds|donne|previens|tiens)(?:s|z|ez)?-(?:moi|nous)|tiens(?:-moi| moi) au courant|can you|could you|let me know|kan je|kun je|laat (?:me|iets) weten)\b|^(?:confirme|reponds|rappelle|previens)(?:z|ez)?\b/;
const SMALL_TALK =
  /^(?:(?:salut|hello|coucou|bonjour|hey)[ ,!]*)?(?:ca va|comment (?:ca va|vas-tu|tu vas|allez-vous)|tu vas bien|vous allez bien|quoi de neuf|ah (?:bon|oui)|ah ouais|vraiment|serieux|hein|n'est-ce pas|non|oui|ok)\b[^\p{L}]*(?:toi|vous)?[^\p{L}]*$/u;
/** Un premier mot suivi d'une virgule n'est pas toujours un prénom. */
const OPENERS = new Set(
  (
    "bonjour salut hello coucou hey bonsoir bon alors ok okay oui non super merci dis dites sinon euh bref donc ah oh voila parfait top cool genial " +
    "desole pardon attention rappel question info urgent finalement plutot demain aujourd'hui lundi mardi mercredi jeudi vendredi samedi dimanche " +
    "enfin ensuite puis apres avant dernierement normalement apparemment tiens ecoute ecoutez regarde regardez exact voyons hoi dag hi tous toutes"
  ).split(" "),
);

function addressedToOther(sentence: string, folded: string, others: readonly string[]): boolean {
  if (ME.test(folded)) return false;
  for (const n of others)
    if (new RegExp(`(?:^${n}\\s*[,:]|@${n}(?![\\p{L}])|,\\s*${n}\\s*[?!.]*$|(?:^|[^\\p{L}])toi,?\\s+${n}(?![\\p{L}]))`, "u").test(folded))
      return true;
  // « Julie, tu peux… ? » : Julie n'a peut-être encore rien écrit ici.
  const opener = /^@?(\p{Lu}[\p{L}-]{2,})\s*,/u.exec(sentence);
  return Boolean(opener && !OPENERS.has(foldText(opener[1]!)));
}

function demandsOf(entries: readonly PointEntry[], group: boolean): Demand[] {
  const firstNames = [
    ...new Set(
      entries.flatMap((e) => (!e.mine && e.author ? [foldText(e.author).split(/[^\p{L}-]+/u)[0]!] : [])).filter((n) => n.length >= 3),
    ),
  ];
  const mineIds = new Set(entries.filter((e) => e.mine).map((e) => e.id));
  const out = new Map<string, Demand>();
  for (const [i, e] of entries.entries()) {
    if (e.mine || e.context) continue;
    const self = e.author ? foldText(e.author).split(/[^\p{L}-]+/u)[0]! : "";
    const others = firstNames.filter((n) => n !== self && !ME.test(n));
    for (const s of sentences(e.text)) {
      const folded = foldText(s);
      if (SMALL_TALK.test(folded) || !(/\?\s*$/.test(s) || REQUEST.test(folded))) continue;
      if (group && addressedToOther(s, folded, others)) continue;
      const later = entries.slice(i + 1).filter((x) => x.mine);
      const cited = later.some((x) => x.replyTo === e.id);
      const when = whenOf(s, e.at);
      // La même demande répétée ne compte qu'une fois : la dernière.
      out.delete(folded);
      out.set(folded, {
        ...source(e, s),
        to: !group || ME.test(folded) || Boolean(e.replyTo && mineIds.has(e.replyTo)) ? "toi" : "groupe",
        ...when,
        state: cited || (!group && later.length > 0) ? "repondu" : later.length > 0 ? "a-verifier" : "attend",
      });
    }
  }
  return [...out.values()];
}

// ── Changements ─────────────────────────────────────────────────────────

const CORRECTS = /^(?:ah |euh |oups,? )?(?:non|finalement|plutot|correction|erreur|pardon|oups|en fait|changement)\b/;
type Known = { value: string; entry: PointEntry; words: string[] };

const dayName = new Intl.DateTimeFormat("fr-BE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
const sayDay = (date: string) => dayName.format(new Date(`${date}T12:00:00Z`));
const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const sayTime = (t: string) => `${Number(t.slice(0, 2))} h${t.endsWith(":00") ? "" : ` ${t.slice(3)}`}`;
const NAMES = {
  heure: ["L'heure", "e", "Nouvelle heure"],
  lieu: ["Le lieu", "", "Nouveau lieu"],
  jour: ["La date", "e", "Nouvelle date"],
} as const;

function summary(what: "heure" | "lieu" | "jour", from: string | null, to: string, stage: Stage): string {
  const say = (v: string) => (what === "heure" ? sayTime(v) : what === "jour" ? sayDay(v) : `« ${v} »`);
  const [name, e, fresh] = NAMES[what];
  if (stage === "proposition")
    return from
      ? `${capital(say(to))} est proposé au lieu de ${say(from)}.`
      : `${fresh} proposé${what === "lieu" ? "" : "e"} : ${say(to)}.`;
  if (!from) return `${fresh} : ${say(to)}.`;
  return what === "heure"
    ? `${name} est passé${e} de ${say(from)} à ${say(to)}.`
    : `${name} a changé : ${say(to)} au lieu de ${say(from)}.`;
}

function changesOf(entries: readonly PointEntry[]): Shift[] {
  let out: Shift[] = [];
  const known: Partial<Record<"heure" | "lieu" | "jour", Known>> = {};
  for (const e of entries) {
    for (const s of sentences(e.text)) {
      const folded = foldText(s);
      const words = topicWords(s);
      const signal = changeIn(s, e.at);
      const shown = !e.mine && !e.context;
      if (signal?.cancelled || signal?.withdrawn) {
        const cancelled = signal.cancelled;
        // « Annulé ? » demande, n'annonce rien.
        if (shown && !/\?\s*$/.test(s))
          out.push({
            ...source(e, s),
            what: cancelled ? "annulation" : "maintien",
            from: null,
            to: null,
            fromEntryId: null,
            stage: signal.stage,
            summary: cancelled ? "Une annulation est annoncée." : "Ce qui était prévu est maintenu.",
          });
        continue;
      }
      const { fresh, old } = clocks(s);
      const values = { heure: fresh, lieu: placeOf(s), jour: whenOf(s, e.at).date };
      const stage: Stage = signal?.stage ?? "rectification";
      const found: Shift[] = [];
      for (const what of ["heure", "lieu", "jour"] as const) {
        const to = values[what];
        if (!to) continue;
        const before = known[what];
        const near = before && e.at.getTime() - before.entry.at.getTime() < FOLLOW_DAYS * DAY;
        const linked = near && (commonWords(before.words, words).length > 0 || CORRECTS.test(folded));
        known[what] = { value: to, entry: e, words: linked ? [...new Set([...before.words, ...words])] : words };
        // « Correction : 11 h 30 » corrige sans verbe de changement.
        if (!signal?.moves && !(linked && CORRECTS.test(folded))) continue;
        const from = (what === "heure" ? old : null) ?? (linked ? before.value : null);
        if (from !== null && foldText(from) === foldText(to)) continue;
        // 10 h, puis 11 h, puis 12 h : une seule ligne, de 10 h à 12 h ; revenue à 10 h, plus rien n'a changé.
        const chained = from === null ? undefined : out.findLast((c) => c.what === what && c.to === from && c.from !== null);
        if (chained) out = out.filter((c) => c !== chained);
        const start = chained?.from ?? from;
        if (start !== null && foldText(start) === foldText(to)) continue;
        if (!shown && !chained) continue;
        found.push({
          ...source(e, s),
          what,
          from: start,
          to,
          fromEntryId: chained?.fromEntryId ?? (from !== null && linked ? before.entry.id : null),
          stage,
          summary: summary(what, start, to, stage),
        });
      }
      // « Plutôt 11 h samedi » après « 10 h » : l'heure a changé ; le jour, simplement redit, ne fait pas une ligne de plus.
      out.push(...(found.some((c) => c.from !== null) ? found.filter((c) => c.from !== null) : found));
    }
  }
  return out;
}

// ── Ensemble ────────────────────────────────────────────────────────────

const source = (e: PointEntry, text: string): Source => ({ entryId: e.id, author: e.author, at: e.at, text });

/** `entries` : du plus ancien au plus récent, les réponses d'Alex comprises. */
export function pointsOf(
  entries: readonly PointEntry[],
  options: { group: boolean; marks?: ReadonlyMap<string, DecisionState | null> },
): Points {
  const shown = new Set(entries.filter((e) => !e.context).map((e) => e.id));
  const demands = demandsOf(entries, options.group);
  const changes = changesOf(entries);
  const decisions = decisionsOf(
    entries.map((e) => ({ id: e.id, author: e.mine ? null : e.author, at: e.at, text: e.text })),
    options.marks,
  )
    .filter((d) => d.state === "confirmee" && shown.has(d.entryId))
    .map((d) => ({ entryId: d.entryId, author: d.author, at: d.at, text: d.text }));
  const used = new Set([...demands, ...changes, ...decisions].map((p) => `${p.entryId}/${p.text}`));
  const dates = entries
    .filter((e) => !e.mine && !e.context)
    .flatMap((e) =>
      sentences(e.text).flatMap((s) => {
        const when = whenOf(s, e.at);
        if (used.has(`${e.id}/${s}`) || !(when.vague || (when.date && when.date >= localDate(e.at)))) return [];
        return [{ ...source(e, s), ...when }];
      }),
    );
  return { demands, changes, decisions, dates };
}
