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
};
export type Passage = { text: string; start: number | null; unsure: boolean };

const UNSURE_BELOW = -0.7;
const SILENCE_ABOVE = 0.6;
export const MAX_TRANSCRIPT = 64_000;

/** Des génériques de sous-titres appris par le modèle, qu'il écrit sur un silence. Jamais retirés au milieu d'une phrase. */
const INVENTED =
  /^(?:(?:sous-titr\p{L}*|soustitr\p{L}*|sous-titres).{0,60}(?:amara\.org|radio-canada|st'? ?501|soci[eé]t[eé])\b.*|merci d'avoir regard[eé].{0,30}|abonnez-vous.{0,40}|thanks for watching.{0,20}|ondertitel\p{L}* .{0,60}|\[.{0,30}\]|\(.{0,30}\)|\*.{0,30}\*|[♪♫\s.…]+)$/iu;

export function passagesOf(segments: readonly Segment[]): Passage[] {
  const out: Passage[] = [];
  let size = 0;
  for (const s of segments) {
    const text = s.text.replace(/\s+/g, " ").trim();
    if (!text || INVENTED.test(text)) continue;
    // En boucle sur un bruit, le modèle répète la même phrase.
    if (out.at(-1)?.text === text) continue;
    size += text.length;
    if (size > MAX_TRANSCRIPT) break;
    out.push({
      text,
      start: s.start === null || !Number.isFinite(s.start) || s.start < 0 ? null : Math.floor(s.start),
      unsure: (s.confidence !== null && s.confidence < UNSURE_BELOW) || (s.silence !== null && s.silence > SILENCE_ABOVE),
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
