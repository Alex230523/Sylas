import { addDays, isLocalDate, weekdayOf } from "../../lib/time";
import { formatRecurrence, WEEKDAY_CODES, type Recurrence, type WeekdayCode } from "./recurrence-rules";

/**
 * Saisie rapide en français : une phrase devient une tâche rangée.
 *
 *   « Appeler le comptable demain 14h #pret @appels !haute ~30min »
 *   → titre « Appeler le comptable », échéance demain à 14:00, contexte Prêt,
 *     catégorie Appels, importance haute, durée 30 minutes.
 *
 * Reconnu (le reste devient le titre) :
 * - `#contexte` et `@catégorie` (identifiant ou nom, sans accents ni majuscules) ;
 * - `!basse`, `!normale`, `!haute`, `!critique`, `!1`…`!4`, `!!` (haute), `!!!` (critique) ;
 * - `~30min`, `~1h`, `~1h30` (durée estimée) ;
 * - dates : aujourd'hui, ce soir, demain (matin, soir…), après-demain, lundi…
 *   dimanche (le prochain), semaine prochaine, dans 3 jours / 2 semaines / 1 mois,
 *   le 15, 15/11, 15/11/2027, 15 novembre, le 1er décembre 2027, fin du mois ;
 * - heures : 14h, 14h30, 14:30, à 9h, midi ;
 * - répétitions : chaque jour, tous les lundis, toutes les 2 semaines, chaque mois, tous les ans.
 *
 * Fonction pure (aucun accès à la base) : le cockpit l'utilise aussi pour
 * afficher un aperçu pendant la frappe. Un mot inconnu après # ou @ reste
 * dans le titre plutôt que d'être perdu.
 */
export type QuickAddOption = { id: string; label: string };

export type QuickAddResult = {
  title: string;
  contextId?: string;
  categoryId?: string;
  importance?: 1 | 2 | 3 | 4;
  dueOn?: string;
  dueTime?: string;
  estimateMinutes?: number;
  recurrence?: string;
  /** Ce qui a été compris, en clair (aperçu sous le champ de saisie). */
  recognized: string[];
};

const MONTHS = ["janvier", "fevrier", "mars", "avril", "mai", "juin", "juillet", "aout", "septembre", "octobre", "novembre", "decembre"];
const WEEKDAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];
const NUMBER_WORDS: Record<string, number> = {
  un: 1,
  une: 1,
  deux: 2,
  trois: 3,
  quatre: 4,
  cinq: 5,
  six: 6,
  sept: 7,
  huit: 8,
  neuf: 9,
  dix: 10,
};
const IMPORTANCE_WORDS: Record<string, 1 | 2 | 3 | 4> = {
  "1": 1,
  "2": 2,
  "3": 3,
  "4": 4,
  basse: 1,
  normale: 2,
  haute: 3,
  urgent: 3,
  urgente: 3,
  critique: 4,
};
const IMPORTANCE_LABELS = { 1: "basse", 2: "normale", 3: "haute", 4: "critique" } as const;
const MOMENTS: Record<string, string> = { matin: "09:00", midi: "12:00", "apres-midi": "14:00", "apres midi": "14:00", soir: "19:00" };

/** Minuscules sans accents, caractère par caractère (les positions restent alignées sur le texte d'origine). */
export function foldText(text: string): string {
  let out = "";
  for (const c of text) {
    const base = c
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();
    out += base.length === c.length ? base : c.length === c.toLowerCase().length ? c.toLowerCase() : c;
  }
  return out.replace(/’/g, "'");
}

/** Forme comparable d'un nom de contexte ou de catégorie : « Powerchair Manager » → « powerchairmanager ». */
function key(value: string): string {
  return foldText(value).replace(/[^a-z0-9]/g, "");
}

function findOption(word: string, options: QuickAddOption[]): QuickAddOption | undefined {
  const k = key(word);
  if (!k) return undefined;
  return options.find((o) => key(o.id) === k) ?? options.find((o) => key(o.label) === k);
}

function pad(n: number): string {
  return String(n).padStart(2, "0");
}

function lastDayOfMonth(date: string): string {
  const [y, m] = date.split("-").map(Number) as [number, number];
  return `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;
}

function addMonths(date: string, months: number): string {
  const [y, m, d] = date.split("-").map(Number) as [number, number, number];
  const total = y * 12 + (m - 1) + months;
  const year = Math.floor(total / 12);
  const month = (total % 12) + 1;
  const day = Math.min(d, new Date(Date.UTC(year, month, 0)).getUTCDate());
  return `${year}-${pad(month)}-${pad(day)}`;
}

/** Jour/mois sans année : cette année si la date n'est pas passée, sinon l'an prochain. */
function upcomingDate(day: number, month: number, today: string, year?: number): string | undefined {
  const thisYear = Number(today.slice(0, 4));
  const fullYear = year === undefined ? thisYear : year < 100 ? 2000 + year : year;
  let candidate = `${fullYear}-${pad(month)}-${pad(day)}`;
  if (!isLocalDate(candidate)) return undefined;
  if (year === undefined && candidate < today) candidate = `${thisYear + 1}-${pad(month)}-${pad(day)}`;
  return isLocalDate(candidate) ? candidate : undefined;
}

/** Prochain jour de semaine STRICTEMENT après aujourd'hui (« lundi » dit un lundi = lundi prochain). */
function nextWeekday(index: number, today: string): string {
  const delta = (index - weekdayOf(today) + 7) % 7 || 7;
  return addDays(today, delta);
}

type Span = { start: number; end: number };

/** Essaie chaque reconnaissance dans l'ordre et s'arrête à la première qui aboutit. */
function firstOf(...attempts: (() => boolean)[]): boolean {
  return attempts.some((attempt) => attempt());
}

export function parseQuickAdd(
  text: string,
  options: { today: string; contexts?: QuickAddOption[]; categories?: QuickAddOption[] },
): QuickAddResult {
  const source = text.replace(/\s+/g, " ").trim();
  const folded = foldText(source);
  const removed: Span[] = [];
  const result: QuickAddResult = { title: source, recognized: [] };
  const today = options.today;

  /** Cherche un motif dans le texte replié, hors des morceaux déjà consommés. */
  const take = (re: RegExp, handle: (m: RegExpExecArray) => boolean): boolean => {
    const global = new RegExp(re.source, re.flags.includes("g") ? re.flags : `${re.flags}g`);
    for (let m = global.exec(folded); m; m = global.exec(folded)) {
      const start = m.index;
      const end = start + m[0].length;
      if (removed.some((s) => start < s.end && end > s.start)) continue;
      if (handle(m)) {
        removed.push({ start, end });
        return true;
      }
    }
    return false;
  };
  const takeAll = (re: RegExp, handle: (m: RegExpExecArray) => boolean) => {
    while (take(re, handle));
  };

  // 1. Étiquettes : #contexte, @catégorie, !importance, ~durée.
  takeAll(/(?:^|\s)#([\p{L}\p{N}_-]+)/u, (m) => {
    if (result.contextId) return false;
    const found = findOption(m[1]!, options.contexts ?? []);
    if (!found) return false;
    result.contextId = found.id;
    result.recognized.push(`Contexte : ${found.label}`);
    return true;
  });
  takeAll(/(?:^|\s)@([\p{L}\p{N}_-]+)/u, (m) => {
    if (result.categoryId) return false;
    const found = findOption(m[1]!, options.categories ?? []);
    if (!found) return false;
    result.categoryId = found.id;
    result.recognized.push(`Catégorie : ${found.label}`);
    return true;
  });
  take(/(?:^|\s)(!!!|!!|![1-4]|!(?:basse|normale|haute|urgente?|critique))(?=\s|$)/, (m) => {
    const token = m[1]!;
    result.importance = token === "!!!" ? 4 : token === "!!" ? 3 : IMPORTANCE_WORDS[token.slice(1)];
    if (!result.importance) return false;
    result.recognized.push(`Importance : ${IMPORTANCE_LABELS[result.importance]}`);
    return true;
  });
  take(/(?:^|\s)~(\d{1,3})\s?(min|m|h)(\d{2})?(?=\s|$)/, (m) => {
    const value = Number(m[1]);
    const minutes = m[2] === "h" ? value * 60 + Number(m[3] ?? 0) : value;
    if (minutes < 1 || minutes > 1440) return false;
    result.estimateMinutes = minutes;
    result.recognized.push(
      `Durée : ${minutes >= 60 ? `${Math.floor(minutes / 60)} h${minutes % 60 ? ` ${pad(minutes % 60)}` : ""}` : `${minutes} min`}`,
    );
    return true;
  });

  // 2. Répétitions.
  let recurrence: Recurrence | undefined;
  const unit = (word: string): Recurrence["freq"] | undefined =>
    word.startsWith("jour")
      ? "DAILY"
      : word.startsWith("semaine")
        ? "WEEKLY"
        : word === "mois"
          ? "MONTHLY"
          : /^(an|ans|annee|annees)$/.test(word)
            ? "YEARLY"
            : undefined;
  firstOf(
    () =>
      take(/\b(?:tous les|toutes les)\s+(\d{1,3}|deux|trois|quatre|cinq|six|dix)\s+(jours|semaines|mois|ans)\b/, (m) => {
        const freq = unit(m[2]!);
        const interval = NUMBER_WORDS[m[1]!] ?? Number(m[1]);
        if (!freq || !interval) return false;
        recurrence = { freq, interval, byDay: [] };
        return true;
      }),
    () =>
      take(/\b(?:chaque|tous les|toutes les)\s+(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)s?\b/, (m) => {
        recurrence = { freq: "WEEKLY", interval: 1, byDay: [WEEKDAY_CODES[WEEKDAYS.indexOf(m[1]!)] as WeekdayCode] };
        return true;
      }),
    () =>
      take(/\b(?:chaque|tous les|toutes les)\s+(jour|jours|semaine|semaines|mois|an|ans|annee|annees)\b/, (m) => {
        const freq = unit(m[1]!);
        if (!freq) return false;
        recurrence = { freq, interval: 1, byDay: [] };
        return true;
      }),
  );
  if (recurrence) {
    result.recurrence = formatRecurrence(recurrence);
  }

  // 3. Date (la première trouvée).
  let due: string | undefined;
  let moment: string | undefined;
  const setDue = (date: string | undefined) => {
    if (!date) return false;
    due = date;
    return true;
  };
  const momentAfter = String.raw`(?:\s+(matin|midi|apres[- ]midi|soir))?`;
  firstOf(
    () =>
      take(new RegExp(String.raw`\b(?:aujourd'hui|auj)\b${momentAfter}`), (m) => {
        moment = m[1];
        return setDue(today);
      }),
    () =>
      take(/\bce soir\b/, () => {
        moment = "soir";
        return setDue(today);
      }),
    () =>
      take(new RegExp(String.raw`\bapres[- ]demain\b${momentAfter}`), (m) => {
        moment = m[1];
        return setDue(addDays(today, 2));
      }),
    () =>
      take(new RegExp(String.raw`\bdemain\b${momentAfter}`), (m) => {
        moment = m[1];
        return setDue(addDays(today, 1));
      }),
    () =>
      take(/\bdans\s+(\d{1,3}|un|une|deux|trois|quatre|cinq|six|sept|huit|neuf|dix)\s+(jours?|semaines?|mois)\b/, (m) => {
        const n = NUMBER_WORDS[m[1]!] ?? Number(m[1]);
        const word = m[2]!;
        return setDue(
          word.startsWith("jour") ? addDays(today, n) : word.startsWith("semaine") ? addDays(today, 7 * n) : addMonths(today, n),
        );
      }),
    () => take(/\b(?:la\s+)?semaine prochaine\b/, () => setDue(nextWeekday(0, today))),
    () => take(/\bfin du mois\b/, () => setDue(lastDayOfMonth(today))),
    () =>
      take(
        new RegExp(String.raw`\b(?:le\s+)?(lundi|mardi|mercredi|jeudi|vendredi|samedi|dimanche)(?:\s+prochain)?\b${momentAfter}`),
        (m) => {
          moment = m[2];
          return setDue(nextWeekday(WEEKDAYS.indexOf(m[1]!), today));
        },
      ),
    () =>
      take(/\b(?:le\s+)?(\d{1,2})[/.](\d{1,2})(?:[/.](\d{4}|\d{2}))?\b/, (m) =>
        setDue(upcomingDate(Number(m[1]), Number(m[2]), today, m[3] ? Number(m[3]) : undefined)),
      ),
    () =>
      take(new RegExp(String.raw`\b(?:le\s+)?(1er|\d{1,2})\s+(${MONTHS.join("|")})(?:\s+(\d{4}))?\b`), (m) =>
        setDue(upcomingDate(m[1] === "1er" ? 1 : Number(m[1]), MONTHS.indexOf(m[2]!) + 1, today, m[3] ? Number(m[3]) : undefined)),
      ),
    () =>
      take(/\ble\s+(1er|\d{1,2})\b(?![/.:h]\d)/, (m) => {
        const day = m[1] === "1er" ? 1 : Number(m[1]);
        let candidate = `${today.slice(0, 8)}${pad(day)}`;
        if (!isLocalDate(candidate) || candidate < today) candidate = `${addMonths(`${today.slice(0, 8)}01`, 1).slice(0, 8)}${pad(day)}`;
        return setDue(isLocalDate(candidate) ? candidate : undefined);
      }),
  );

  // 4. Heure.
  let time: string | undefined;
  firstOf(
    () =>
      take(/(?:\ba\s+)?\b([01]?\d|2[0-3])\s?(?:h|:)\s?([0-5]\d)?\b/, (m) => {
        // « 14:30 » ou « 14h » / « 14h30 » ; un nombre seul n'est jamais une heure.
        if (!m[0].includes("h") && !m[2]) return false;
        time = `${pad(Number(m[1]))}:${m[2] ?? "00"}`;
        return true;
      }),
    () =>
      take(/(?:\ba\s+)?\bmidi\b/, () => {
        time = "12:00";
        return true;
      }),
  );
  if (!time && moment) time = MOMENTS[moment.replace("-", " ") === "apres midi" ? "apres-midi" : moment];

  if (recurrence && !due) {
    // « tous les lundis » : la première échéance est le prochain lundi (ou aujourd'hui si c'est lundi).
    const first = recurrence.byDay[0];
    due = first ? (weekdayOf(today) === WEEKDAY_CODES.indexOf(first) ? today : nextWeekday(WEEKDAY_CODES.indexOf(first), today)) : today;
  }
  if (time && !due) due = today;
  if (due) {
    result.dueOn = due;
    result.recognized.push(`Échéance : ${due}`);
  }
  if (time) {
    result.dueTime = time;
    result.recognized.push(`Heure : ${time}`);
  }
  if (result.recurrence) result.recognized.push(`Répétition : ${result.recurrence}`);

  // Titre : le texte d'origine sans les morceaux reconnus, ni les petits mots laissés en bout de phrase.
  let title = "";
  let cursor = 0;
  for (const span of [...removed].sort((a, b) => a.start - b.start)) {
    title += `${source.slice(cursor, span.start)} `;
    cursor = span.end;
  }
  title += source.slice(cursor);
  title = title.replace(/\s+/g, " ").trim();
  for (let i = 0; i < 3; i++) title = title.replace(/\s+(?:pour|le|la|les|à|avant|vers|dès|d'ici|d’ici|et|,)$/i, "").trim();
  title = title.replace(/[\s,;:–-]+$/, "").trim();
  result.title = title || source;
  return result;
}
