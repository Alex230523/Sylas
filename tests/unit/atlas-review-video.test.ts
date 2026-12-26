import { describe, expect, it } from "vitest";
import {
  frameAt,
  MAX_ITEMS,
  MAX_LINES,
  pickVideoType,
  reviewSlides,
  VIDEO,
  videoDurationMs,
  wrapText,
} from "@/domains/travel/review-video";
import type { ReviewSequence } from "@/domains/travel/year-review";

/** La vidéo du bilan : ce qui se dessine et quand. Pur, sur un bilan fictif. */
const sequence = (extra: Partial<ReviewSequence> = {}): ReviewSequence => ({
  id: "ouverture",
  number: "01",
  title: "Ouverture",
  lines: ["Une ligne."],
  items: [],
  ...extra,
});

describe("diapositives de la vidéo", () => {
  it("avec une photo de couverture, la vidéo ouvre sur elle, puis la carte, puis les séquences", () => {
    const sequences = [{ id: "ouverture" as const, number: "01", title: "Ouverture", lines: ["Une ligne."], items: [] }];
    const plain = reviewSlides("Mon année fictive", sequences);
    const withPhoto = reviewSlides("Mon année fictive", sequences, { caption: "Grand tour fictif" });
    expect(plain.map((s) => s.kind)).toEqual(["cover", "sequence"]);
    expect(withPhoto.map((s) => s.kind)).toEqual(["photo", "cover", "sequence"]);
    expect(withPhoto[0]).toMatchObject({ title: "Mon année fictive", lines: ["Grand tour fictif"] });
    // Une diapositive de plus : trois secondes et demie de plus.
    expect(videoDurationMs(withPhoto.length) - videoDurationMs(plain.length)).toBe(VIDEO.slideMs);
    expect(reviewSlides("Mon année fictive", sequences, null)).toEqual(plain);
  });

  it("une couverture, puis une diapositive par séquence, dans l'ordre du bilan", () => {
    const slides = reviewSlides("Mon année 2025", [sequence(), sequence({ id: "decouvertes", number: "02", title: "Découvertes" })]);
    expect(slides.map((s) => [s.kind, s.number, s.title])).toEqual([
      ["cover", "", "Mon année 2025"],
      ["sequence", "01", "Ouverture"],
      ["sequence", "02", "Découvertes"],
    ]);
  });

  it("une diapositive reste lisible : lignes et éléments bornés, le reste compté", () => {
    const items = Array.from({ length: 9 }, (_, i) => ({ label: `Lieu ${i}`, detail: i === 0 ? "3 nuits" : undefined }));
    const [, slide] = reviewSlides("Titre", [sequence({ lines: ["a", "b", "c", "d", "e", "f"], items })]);
    expect(slide!.lines).toHaveLength(MAX_LINES);
    expect(slide!.items).toHaveLength(MAX_ITEMS);
    expect(slide!.items[0]).toBe("Lieu 0 · 3 nuits");
    expect(slide!.more).toBe(3);
    const long = reviewSlides("x".repeat(400), [sequence({ lines: [`mot ${"très ".repeat(80)}long`] })]);
    expect(long[0]!.title.length).toBeLessThanOrEqual(150);
    expect(long[1]!.lines[0]!.endsWith("…")).toBe(true);
  });

  it("un bilan sans séquence donne quand même sa couverture", () => {
    expect(reviewSlides("Mon année 2019", [])).toHaveLength(1);
  });
});

describe("déroulé", () => {
  it("chaque diapositive dure le même temps, avec un fondu à l'entrée et à la sortie", () => {
    expect(videoDurationMs(3)).toBe(3 * VIDEO.slideMs);
    expect(frameAt(0, 3)).toEqual({ index: 0, opacity: 0 });
    expect(frameAt(VIDEO.fadeMs / 2, 3)).toEqual({ index: 0, opacity: 0.5 });
    expect(frameAt(VIDEO.slideMs / 2, 3)).toEqual({ index: 0, opacity: 1 });
    expect(frameAt(VIDEO.slideMs - VIDEO.fadeMs / 4, 3)).toEqual({ index: 0, opacity: 0.25 });
    expect(frameAt(VIDEO.slideMs + VIDEO.fadeMs, 3)).toEqual({ index: 1, opacity: 1 });
    expect(frameAt(3 * VIDEO.slideMs - 1, 3)!.index).toBe(2);
  });

  it("avant le début et après la fin : plus rien à dessiner", () => {
    expect(frameAt(-1, 3)).toBeNull();
    expect(frameAt(3 * VIDEO.slideMs, 3)).toBeNull();
    expect(frameAt(0, 0)).toBeNull();
  });
});

describe("format et mise en lignes", () => {
  it("MP4 quand le navigateur sait l'enregistrer, sinon WebM, sinon rien", () => {
    expect(pickVideoType(() => true)).toEqual({ type: "video/mp4;codecs=avc1", extension: "mp4" });
    expect(pickVideoType((t) => t.startsWith("video/webm"))).toEqual({ type: "video/webm;codecs=vp9", extension: "webm" });
    expect(pickVideoType((t) => t === "video/webm")).toEqual({ type: "video/webm", extension: "webm" });
    expect(pickVideoType(() => false)).toBeNull();
  });

  it("coupe aux mots, sans dépasser la largeur ; au-delà du nombre de lignes, des points de suspension", () => {
    const measure = (text: string) => text.length * 10;
    expect(wrapText("un deux trois quatre", 90, measure)).toEqual(["un deux", "trois", "quatre"]);
    expect(wrapText("court", 500, measure)).toEqual(["court"]);
    expect(wrapText("un deux trois quatre cinq six", 90, measure, 2)).toEqual(["un deux", "trois…"]);
    // Un mot plus large que la ligne reste entier : on ne coupe pas au milieu d'un mot.
    expect(wrapText("anticonstitutionnellement oui", 90, measure)).toEqual(["anticonstitutionnellement", "oui"]);
    expect(wrapText("", 90, measure)).toEqual([]);
  });
});
