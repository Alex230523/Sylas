/**
 * Ce qu'on garde d'une transcription automatique (V7 MSG9, étape 17B). Fichier pur. Le moteur invente parfois une phrase
 * dans un silence, et ses passages peu sûrs ne doivent jamais fonder une décision ou une échéance.
 */
export type Segment = {
  text: string;
  /** En secondes ; null : le moteur ne l'a pas donné. */
  start: number | null;
  /** Moyenne des log-probabilités : 0 est certain, sous -1 whisper lui-même doute. */
  confidence: number | null;
  silence: number | null;
  /** Des morceaux de mots, avec la probabilité que le moteur leur donne. */
  words?: { text: string; probability: number }[];
};
export type Passage = { text: string; start: number | null; unsure: boolean };

/**
 * Seuils réglés sur le vrai modèle (ADR 0066) : quand il se trompe, la moyenne du passage reste bonne et c'est un mot qui
 * est faible (« l'auveur » pour « onze heures » : 0,11). Sous 0,3, aucun passage juste de la mesure ; pas toutes les erreurs.
 */
const UNSURE_BELOW = -0.35;
const WEAK_WORD = 0.3;
const SILENCE_ABOVE = 0.6;

const isUnsure = (s: Segment): boolean =>
  (s.confidence !== null && s.confidence < UNSURE_BELOW) ||
  (s.silence !== null && s.silence > SILENCE_ABOVE) ||
  // Une virgule hésitante ne dit rien du sens.
  (s.words ?? []).some((w) => w.probability < WEAK_WORD && /[\p{L}\p{N}]/u.test(w.text));
export const MAX_TRANSCRIPT = 64_000;

/** Des génériques de sous-titres appris par le modèle, qu'il écrit sur un silence. Jamais retirés au milieu d'une phrase. */
const INVENTED =
  /^(?:(?:sous-titr\p{L}*|soustitr\p{L}*|sous-titres).{0,60}(?:amara\.org|radio-canada|st'? ?501|soci[eé]t[eé])\b.*|merci d'avoir regard[eé].{0,30}|abonnez-vous.{0,40}|thanks for watching.{0,20}|ondertitel\p{L}* .{0,60}|\[.{0,30}\]|\(.{0,30}\)|\*.{0,30}\*|[♪♫\s.…]+)$/iu;

export function passagesOf(segments: readonly Segment[]): Passage[] {
  const out: Passage[] = [];
  let size = 0;
  let follows = false;
  for (const s of segments) {
    const text = s.text.replace(/\s+/g, " ").trim();
    if (!text || INVENTED.test(text)) {
      follows = false;
      continue;
    }
    const unsure = isUnsure(s);
    // Un passage coupé au milieu d'un mot (« sam », « edi ») commence sans espace : il finit le précédent.
    const last = out.at(-1);
    if (follows && last && !/^\s/.test(s.text) && /^[\p{Ll}\p{N}'’-]/u.test(text) && /[\p{L}\p{N}'’-]$/u.test(last.text)) {
      size += text.length;
      if (size > MAX_TRANSCRIPT) break;
      last.text += text;
      last.unsure ||= unsure;
      continue;
    }
    follows = true;
    // En boucle sur un bruit, le modèle répète la même phrase.
    if (out.at(-1)?.text === text) continue;
    size += text.length;
    if (size > MAX_TRANSCRIPT) break;
    out.push({
      text,
      start: s.start === null || !Number.isFinite(s.start) || s.start < 0 ? null : Math.floor(s.start),
      unsure,
    });
  }
  return out;
}

/** Le texte où SYLAS peut chercher une demande ou une date : les passages sûrs seulement. */
export const sureText = (passages: readonly Passage[]): string =>
  passages
    .filter((p) => !p.unsure)
    .map((p) => p.text)
    .join(" ");

/** L'instant du vocal où commence une phrase tirée de `sureText` ; null si le moteur ne l'a pas donné. */
export function instantOf(passages: readonly Passage[], sentence: string): number | null {
  const text = sureText(passages);
  const at = text.indexOf(sentence);
  if (at < 0) return null;
  let end = 0;
  for (const p of passages) {
    if (p.unsure) continue;
    end += p.text.length + 1;
    if (at < end) return p.start;
  }
  return null;
}
