"use client";

import { useRef, useState } from "react";
import { frameAt, pickVideoType, reviewSlides, VIDEO, videoDurationMs, wrapText, type VideoSlide } from "@/domains/travel/review-video";
import type { ReviewSequence } from "@/domains/travel/year-review";
import { Feedback, useAction } from "../use-action";

/**
 * « Enregistrer la vidéo » du bilan (atlas, lot 13). Le navigateur dessine les
 * diapositives sur un canevas et l'enregistre : rien n'est envoyé nulle part,
 * aucun service ne fabrique la vidéo. L'enregistrement dure le temps de la
 * vidéo (trois secondes et demie par séquence) ; l'onglet doit rester affiché,
 * sinon le navigateur ralentit le dessin.
 */
const token = (name: string, fallback: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

async function loadMap(href: string): Promise<HTMLImageElement | null> {
  try {
    const response = await fetch(href, { credentials: "same-origin" });
    if (!response.ok) return null;
    const url = URL.createObjectURL(new Blob([await response.text()], { type: "image/svg+xml" }));
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("carte illisible"));
      image.src = url;
    });
    URL.revokeObjectURL(url);
    return image;
  } catch {
    // Sans carte, la couverture garde son titre : la vidéo se fait quand même.
    return null;
  }
}

/** La photo de couverture, par la route privée des photos de voyage (même origine : le canevas reste enregistrable). */
async function loadPhoto(src: string): Promise<HTMLImageElement | null> {
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error("photo illisible"));
      image.src = src;
    });
    return image.naturalWidth > 0 ? image : null;
  } catch {
    // Immich éteint, photo retirée : la vidéo se fait sans elle.
    return null;
  }
}

function draw(
  context: CanvasRenderingContext2D,
  slide: VideoSlide,
  opacity: number,
  map: HTMLImageElement | null,
  colors: Record<string, string>,
  photo: HTMLImageElement | null = null,
) {
  const { width, height } = VIDEO;
  context.globalAlpha = 1;
  context.fillStyle = colors.paper!;
  context.fillRect(0, 0, width, height);
  context.globalAlpha = opacity;
  context.textBaseline = "top";
  const font = (size: number, weight = 400) => `${weight} ${size}px system-ui, -apple-system, "Segoe UI", sans-serif`;
  const measure = (text: string) => context.measureText(text).width;
  if (slide.kind === "photo" && photo) {
    // Plein cadre, rognée au centre ; un voile sombre en bas pour que le titre se lise sur n'importe quelle photo.
    const scale = Math.max(width / photo.naturalWidth, height / photo.naturalHeight);
    const [w, h] = [photo.naturalWidth * scale, photo.naturalHeight * scale];
    context.drawImage(photo, (width - w) / 2, (height - h) / 2, w, h);
    const veil = context.createLinearGradient(0, height * 0.45, 0, height);
    veil.addColorStop(0, "rgba(0, 0, 0, 0)");
    veil.addColorStop(1, "rgba(0, 0, 0, 0.78)");
    context.fillStyle = veil;
    context.fillRect(0, height * 0.45, width, height * 0.55);
    context.fillStyle = "#ffffff";
    context.font = font(58, 700);
    const lines = wrapText(slide.title, width - 160, measure, 2);
    lines.forEach((line, i) => context.fillText(line, 80, height - 130 - (lines.length - 1 - i) * 70));
    context.font = font(26);
    if (slide.lines[0]) context.fillText(wrapText(slide.lines[0], width - 160, measure, 1)[0]!, 80, height - 60);
    return;
  }
  if (slide.kind === "cover" || slide.kind === "photo") {
    if (map) {
      // La carte de l'année porte déjà son titre et son nombre de pays : on la montre entière.
      const scale = Math.min(width / map.naturalWidth, height / map.naturalHeight);
      const [w, h] = [map.naturalWidth * scale, map.naturalHeight * scale];
      context.drawImage(map, (width - w) / 2, (height - h) / 2, w, h);
    } else {
      context.fillStyle = colors.ink!;
      context.font = font(64, 700);
      wrapText(slide.title, width - 160, measure, 3).forEach((line, i) => context.fillText(line, 80, 260 + i * 78));
    }
    return;
  }
  context.fillStyle = colors.accent!;
  context.font = font(26, 600);
  context.fillText(slide.number, 80, 70);
  context.fillStyle = colors.ink!;
  context.font = font(54, 700);
  let y = 110;
  for (const line of wrapText(slide.title, width - 160, measure, 2)) {
    context.fillText(line, 80, y);
    y += 66;
  }
  y += 24;
  context.font = font(30);
  for (const text of slide.lines) {
    for (const line of wrapText(text, width - 160, measure, 2)) {
      context.fillText(line, 80, y);
      y += 42;
    }
    y += 12;
  }
  context.fillStyle = colors.soft!;
  context.font = font(26);
  for (const item of slide.items) {
    if (y > height - 90) break;
    context.fillText(`· ${wrapText(item, width - 190, measure, 1)[0]}`, 96, y);
    y += 36;
  }
  if (slide.more > 0 && y <= height - 60) context.fillText(`… et ${slide.more} de plus`, 96, y);
}

export function ReviewVideoButton({
  title,
  year,
  sequences,
  mapHref,
  photo,
}: {
  title: string;
  year: number;
  sequences: ReviewSequence[];
  mapHref: string;
  /** Photo de couverture du bilan (version privée seulement) : son adresse sur la route privée, et le voyage dont elle vient. */
  photo?: { src: string; caption: string } | null;
}) {
  const action = useAction();
  const [progress, setProgress] = useState<number | null>(null);
  /** Pour le test et pour l'œil : la dernière vidéo a-t-elle ouvert sur la photo ? */
  const [opened, setOpened] = useState<"photo" | "carte" | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const planned = reviewSlides(title, sequences, photo);
  const seconds = Math.round(videoDurationMs(planned.length) / 1000);

  const record = () =>
    action.run(async () => {
      const format = typeof MediaRecorder === "undefined" ? null : pickVideoType((type) => MediaRecorder.isTypeSupported(type));
      const canvas = document.createElement("canvas");
      canvas.width = VIDEO.width;
      canvas.height = VIDEO.height;
      const context = canvas.getContext("2d");
      if (!format || !context || typeof canvas.captureStream !== "function")
        throw new Error("Ce navigateur ne sait pas enregistrer une vidéo. Essaie avec Safari ou Chrome à jour.");
      const colors = {
        paper: token("--panel", "#ffffff"),
        ink: token("--text", "#111827"),
        soft: token("--text-soft", "#374151"),
        accent: token("--accent", "#1d4ed8"),
      };
      const map = await loadMap(mapHref);
      const picture = photo ? await loadPhoto(photo.src) : null;
      // La photo n'a pas pu être lue : la vidéo commence par la carte, comme sans couverture.
      const slides = picture ? planned : reviewSlides(title, sequences);
      setOpened(picture ? "photo" : "carte");
      const stream = canvas.captureStream(VIDEO.fps);
      const recorder = new MediaRecorder(stream, { mimeType: format.type, videoBitsPerSecond: 4_000_000 });
      const chunks: Blob[] = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size) chunks.push(event.data);
      };
      const finished = new Promise<void>((resolve) => (recorder.onstop = () => resolve()));
      draw(context, slides[0]!, 0, map, colors, picture);
      recorder.start(500);
      const started = performance.now();
      let cancelled = false;
      await new Promise<void>((resolve) => {
        const timer = window.setInterval(() => {
          const frame = cancelled ? null : frameAt(performance.now() - started, slides.length);
          if (!frame) {
            window.clearInterval(timer);
            resolve();
            return;
          }
          draw(context, slides[frame.index]!, frame.opacity, map, colors, picture);
          setProgress(Math.round(((performance.now() - started) / videoDurationMs(slides.length)) * 100));
        }, 1000 / VIDEO.fps);
        stop.current = () => {
          cancelled = true;
        };
      });
      recorder.stop();
      await finished;
      stream.getTracks().forEach((track) => track.stop());
      stop.current = null;
      setProgress(null);
      if (cancelled) throw new Error("Enregistrement arrêté : aucun fichier n'a été gardé.");
      const url = URL.createObjectURL(new Blob(chunks, { type: format.type.split(";")[0] }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `sylas-bilan-${year}.${format.extension}`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    }, "Vidéo prête : regarde tes téléchargements.");

  return (
    <span className="stack" style={{ gap: 4 }} data-video-opened={opened ?? undefined}>
      <span className="row" style={{ justifyContent: "flex-start", gap: 8, flexWrap: "wrap" }}>
        <button type="button" className="btn small" disabled={action.busy} onClick={() => void record().finally(() => setProgress(null))}>
          Enregistrer la vidéo ({seconds} s)
        </button>
        {progress !== null && (
          <>
            <span role="status" className="tiny soft">
              Enregistrement : {Math.min(progress, 100)} %. Garde cet onglet affiché.
            </span>
            <button type="button" className="btn small" onClick={() => stop.current?.()}>
              Arrêter
            </button>
          </>
        )}
      </span>
      <Feedback error={action.error} notice={action.notice} code={action.errorCode} />
    </span>
  );
}
