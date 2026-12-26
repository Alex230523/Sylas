import type { ReviewSequence } from "./year-review";

/**
 * La vidéo du bilan de l'année (atlas, lot 13) : ce qui se dessine, image par
 * image. Pur — le dessin et l'enregistrement se font dans le navigateur
 * (`src/components/travel/review-video.tsx`), et rien ne quitte l'appareil.
 *
 * La vidéo suit exactement le bilan affiché : mêmes séquences, même ordre,
 * mêmes phrases. La version de partage du bilan donne donc une vidéo sans
 * budget ni nom de contact.
 */
export const VIDEO = { width: 1280, height: 720, fps: 30, slideMs: 3500, fadeMs: 400 } as const;
/** Au-delà, une diapositive ne serait plus lisible en trois secondes et demie. */
export const MAX_LINES = 4;
export const MAX_ITEMS = 6;
const MAX_CHARS = 150;

export type VideoSlide = {
  kind: "photo" | "cover" | "sequence";
  number: string;
  title: string;
  lines: string[];
  items: string[];
  more: number;
};

const clip = (text: string) => {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > MAX_CHARS ? `${clean.slice(0, MAX_CHARS - 1).trimEnd()}…` : clean;
};

/**
 * La photo de couverture du bilan si elle existe (version privée seulement), puis la carte de l'année, puis une
 * diapositive par séquence du bilan. `photo.caption` : le nom du voyage dont vient la photo.
 */
export function reviewSlides(title: string, sequences: readonly ReviewSequence[], photo?: { caption: string } | null): VideoSlide[] {
  return [
    ...(photo ? [{ kind: "photo" as const, number: "", title: clip(title), lines: [clip(photo.caption)], items: [], more: 0 }] : []),
    { kind: "cover", number: "", title: clip(title), lines: [], items: [], more: 0 },
    ...sequences.map((sequence) => ({
      kind: "sequence" as const,
      number: sequence.number,
      title: clip(sequence.title),
      lines: sequence.lines.slice(0, MAX_LINES).map(clip),
      items: sequence.items.slice(0, MAX_ITEMS).map((item) => clip(item.detail ? `${item.label} · ${item.detail}` : item.label)),
      more: Math.max(0, sequence.items.length - MAX_ITEMS),
    })),
  ];
}

export const videoDurationMs = (slides: number) => slides * VIDEO.slideMs;

/** Où en est la vidéo à un instant : la diapositive, et son opacité (fondu à l'entrée et à la sortie). */
export function frameAt(elapsedMs: number, slides: number): { index: number; opacity: number } | null {
  if (elapsedMs < 0 || elapsedMs >= videoDurationMs(slides)) return null;
  const index = Math.floor(elapsedMs / VIDEO.slideMs);
  const within = elapsedMs - index * VIDEO.slideMs;
  const opacity = Math.min(1, within / VIDEO.fadeMs, (VIDEO.slideMs - within) / VIDEO.fadeMs);
  return { index, opacity: Math.max(0, Math.round(opacity * 100) / 100) };
}

/** Le format que le navigateur sait enregistrer : MP4 (Safari), sinon WebM. `null` : pas d'enregistrement possible. */
export function pickVideoType(supports: (type: string) => boolean): { type: string; extension: "mp4" | "webm" } | null {
  for (const type of ["video/mp4;codecs=avc1", "video/mp4"]) if (supports(type)) return { type, extension: "mp4" };
  for (const type of ["video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"])
    if (supports(type)) return { type, extension: "webm" };
  return null;
}

/** Coupe un texte en lignes d'au plus `width`, mesurées par l'appelant (le canevas). */
export function wrapText(text: string, width: number, measure: (text: string) => number, maxLines = 3): string[] {
  const lines: string[] = [];
  let current = "";
  for (const word of text.split(" ")) {
    const next = current ? `${current} ${word}` : word;
    if (measure(next) <= width || !current) current = next;
    else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  if (lines.length <= maxLines) return lines;
  const kept = lines.slice(0, maxLines);
  kept[maxLines - 1] = `${kept[maxLines - 1]!.replace(/[\s,;:.]+$/, "")}…`;
  return kept;
}
