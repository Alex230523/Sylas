"use client";

import { useEffect, useRef, useState } from "react";
import { api } from "../use-api";
import type { MediaFile } from "@/domains/messages/medias";
import { tabOf } from "@/domains/messages/media-format";
import { MediaFiling } from "./media-filing";
import styles from "./media.module.css";

/**
 * Une pièce d'un message (V7 MSG7 et MSG9, étape 12A). Rien ne se charge d'office : Alex demande, la relève du Mac va
 * chercher ce fichier-là, il s'affiche ici, puis SYLAS l'efface après quelques jours.
 */
export type Media = { type: string; name?: string; size?: number; mime?: string; duration?: number; voice?: boolean };
type Relay = "ok" | "ancien" | "arrete";

const LABELS: Record<string, string> = { image: "Image", video: "Vidéo", audio: "Audio", file: "Fichier", other: "Pièce jointe" };
const VERBS = {
  photos: "Afficher la photo",
  videos: "Charger la vidéo",
  vocaux: "Écouter",
  documents: "Demander le fichier",
  liens: "",
} as const;
const EVERY_MS = 4_000;
const GIVE_UP_MS = 5 * 60_000;

export const sizeLabel = (bytes?: number) =>
  bytes === undefined
    ? null
    : bytes < 1024
      ? `${bytes} o`
      : bytes < 1048576
        ? `${Math.round(bytes / 1024)} Ko`
        : `${(bytes / 1048576).toFixed(1)} Mo`;
const clock = (seconds: number) => `${Math.floor(seconds / 60)}:${String(Math.round(seconds % 60)).padStart(2, "0")}`;
export const mediaLabel = (m: Media) => (m.voice ? "Vocal" : (LABELS[m.type] ?? "Pièce jointe"));

function failureText(error: MediaFile["error"], platform: string): string {
  switch (error) {
    case "expire":
      return `${platform} n'a plus ce fichier : il a expiré ou n'a jamais été téléchargé.`;
    case "introuvable":
      return `Beeper ne retrouve pas ce fichier. Ouvre-le dans ${platform}.`;
    case "refuse":
      return "Ce compte n'est pas parmi ceux que la relève peut lire.";
    case "trop_lourd":
      return `Ce fichier dépasse 20 Mo : ouvre-le dans ${platform}.`;
    default:
      return "Le Mac n'a pas pu l'apporter. Réessaie.";
  }
}

export function MediaPiece({
  entryId,
  index,
  media,
  file: known,
  platform,
  about,
  available,
}: {
  entryId: string;
  index: number;
  media: Media;
  file: MediaFile | null;
  platform: string;
  /** « de Camille, 24 déc. 10:12 » : ce qui distingue deux boutons pareils pour un lecteur d'écran. */
  about: string;
  /** Faux pour une messagerie qui ne donne pas ses fichiers (Slack) : on dit seulement où l'ouvrir. */
  available: boolean;
}) {
  const [own, setOwn] = useState<MediaFile | null>(null);
  const [relay, setRelay] = useState<Relay>("ok");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [late, setLate] = useState(false);
  // La page relue peut en savoir plus que ce composant (demandé dans la galerie), et l'inverse.
  const file = own && (!known || own.id !== known.id || known.status === "pending") ? own : (known ?? own);
  const pendingId = file?.status === "pending" ? file.id : null;

  useEffect(() => {
    if (!pendingId) return;
    const started = Date.now();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - started > GIVE_UP_MS) {
        window.clearInterval(timer);
        setLate(true);
        return;
      }
      api<{ file: MediaFile }>(`/api/messages/medias/${pendingId}/etat`).then(
        (r) => r.file.status !== "pending" && setOwn(r.file),
        () => undefined,
      );
    }, EVERY_MS);
    return () => window.clearInterval(timer);
  }, [pendingId]);

  const ask = async () => {
    setBusy(true);
    setError("");
    setLate(false);
    try {
      const r = await api<{ file: MediaFile; relay: Relay }>("/api/messages/medias", { body: { entryId, index } });
      setOwn(r.file);
      setRelay(r.relay);
    } catch (e) {
      setError((e as Error).message || "La demande n'est pas partie.");
    } finally {
      setBusy(false);
    }
  };

  const facts = [mediaLabel(media), media.name, sizeLabel(media.size), media.duration ? clock(media.duration) : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={styles.piece}>
      {file?.status === "ready" && <Ready file={file} media={media} about={about} />}
      <p className={styles.facts}>
        {facts}
        {!available && <span className="tiny"> — à ouvrir dans {platform}</span>}
        {media.voice && file?.status === "ready" && <span className="tiny"> — vocal non transcrit</span>}
      </p>
      {available && file?.status !== "ready" && (
        <>
          {file?.status === "pending" ? (
            <p className="tiny" role="status">
              {relay === "ancien"
                ? "Demandé, mais l'agent du Mac doit d'abord passer à la version 2.2 (Réglages › Messages)."
                : relay === "arrete"
                  ? "Demandé. Le Mac ne répond pas : le fichier viendra quand il sera allumé, avec Beeper ouvert."
                  : late
                    ? "Toujours en attente du Mac. Reviens plus tard : la demande reste deux jours."
                    : "Le Mac va le chercher…"}
            </p>
          ) : (
            <button type="button" className={`btn small ${styles.ask}`} disabled={busy} onClick={() => void ask()}>
              {file?.status === "failed" ? "Réessayer" : VERBS[tabOf(media)]}
              <span className="sr">
                {" "}
                : {facts} {about}
              </span>
            </button>
          )}
          {(error || file?.status === "failed") && (
            <p className="tiny" role="alert">
              {error || failureText(file!.error, platform)}
            </p>
          )}
        </>
      )}
    </div>
  );
}

function Ready({ file, media, about }: { file: MediaFile; media: Media; about: string }) {
  const src = `/api/messages/medias/${file.id}`;
  const [broken, setBroken] = useState(false);
  const label = `${mediaLabel(media)} ${about}`;
  return (
    <>
      {!broken && file.kind === "image" && (
        <a href={src} target="_blank" rel="noopener" className={styles.frame}>
          {/* Une image privée servie par SYLAS lui-même : l'optimiseur de Next n'a pas la session. */}
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={src} alt={label} loading="lazy" onError={() => setBroken(true)} />
        </a>
      )}
      {!broken && file.kind === "video" && (
        <video
          className={styles.video}
          src={src}
          controls
          playsInline
          preload="metadata"
          aria-label={label}
          onError={() => setBroken(true)}
        />
      )}
      {!broken && file.kind === "audio" && <Player src={src} label={label} onError={() => setBroken(true)} />}
      {broken && (
        <p className="tiny" role="status">
          Ce navigateur ne sait pas ouvrir ce format. Télécharge-le.
        </p>
      )}
      <span className="cluster">
        <a className={`btn small ${styles.ask}`} href={`${src}?telecharger`} download>
          Télécharger<span className="sr"> : {label}</span>
        </a>
        {(file.kind === "image" || file.kind === null) && <MediaFiling fileId={file.id} about={label} />}
      </span>
    </>
  );
}

const SPEEDS = [1, 1.25, 1.5, 2] as const;

/** Un vocal : lecture, progression et durée du navigateur ; quatre vitesses, 2× au plus, sans perdre sa place. */
function Player({ src, label, onError }: { src: string; label: string; onError: () => void }) {
  const ref = useRef<HTMLAudioElement>(null);
  const [speed, setSpeed] = useState<number>(1);
  return (
    <div className={styles.player}>
      <audio
        ref={ref}
        src={src}
        controls
        preload="metadata"
        aria-label={label}
        onError={onError}
        // Certains navigateurs reviennent à 1× quand le son se charge.
        onLoadedMetadata={(e) => {
          e.currentTarget.playbackRate = speed;
        }}
      />
      <div className={styles.speeds} role="group" aria-label="Vitesse de lecture">
        {SPEEDS.map((s) => (
          <button
            key={s}
            type="button"
            aria-pressed={speed === s}
            onClick={() => {
              setSpeed(s);
              if (ref.current) ref.current.playbackRate = s;
            }}
          >
            {String(s).replace(".", ",")}×
          </button>
        ))}
      </div>
    </div>
  );
}
