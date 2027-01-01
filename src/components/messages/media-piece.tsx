"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import { api } from "../use-api";
import type { MediaFile } from "@/domains/messages/medias";
import type { VoiceState } from "@/domains/messages/transcripts";
import { tabOf } from "@/domains/messages/media-format";
import { MediaFiling } from "./media-filing";
import { VoiceText } from "./voice-text";
import styles from "./media.module.css";

/**
 * Une pièce d'un message (V7 MSG7 et MSG9, étape 12A). Alex demande, la relève du Mac va chercher ce fichier-là, il
 * s'affiche ici, puis SYLAS l'efface après quelques jours. Les dernières photos et vidéos de la conversation ouverte
 * sont demandées d'office (`auto`, 1er janvier 2027) ; un document, un vocal ou une pièce ancienne attend un appui.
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
  voice: knownVoice = null,
  platform,
  about,
  available,
  auto = false,
}: {
  entryId: string;
  index: number;
  media: Media;
  file: MediaFile | null;
  /** Le texte du vocal, quand la page l'a déjà ; sinon la pièce le demande une fois le son arrivé. */
  voice?: VoiceState | null;
  platform: string;
  /** « de Camille, 24 déc. 10:12 » : ce qui distingue deux boutons pareils pour un lecteur d'écran. */
  about: string;
  /** Faux pour une messagerie qui ne donne pas ses fichiers (Slack) : on dit seulement où l'ouvrir. */
  available: boolean;
  /** Une photo ou une vidéo récente de la conversation ouverte : demandée dès l'affichage, sans appui. */
  auto?: boolean;
}) {
  const [own, setOwn] = useState<MediaFile | null>(null);
  const [ownVoice, setOwnVoice] = useState<VoiceState | null>(null);
  const [round, setRound] = useState(0);
  const audio = useRef<HTMLAudioElement>(null);
  const [relay, setRelay] = useState<Relay>("ok");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [late, setLate] = useState(false);
  // La page relue peut en savoir plus que ce composant (demandé dans la galerie), et l'inverse.
  const file = own && (!known || own.id !== known.id || known.status === "pending") ? own : (known ?? own);
  // La page relue l'emporte dès qu'elle a le texte ; avant, ce que la pièce a vu elle-même est plus frais.
  const voice = knownVoice?.state === "pret" ? knownVoice : (ownVoice ?? knownVoice);
  const pending = file?.status === "pending";
  const listening = file?.status === "ready" && file.kind === "audio" && (!voice || voice.state === "attente");
  const watchedId = pending || listening ? file.id : null;

  useEffect(() => {
    if (!watchedId) return;
    const started = Date.now();
    let live = true;
    const look = () =>
      api<{ file: MediaFile; voice: VoiceState | null }>(`/api/messages/medias/${watchedId}/etat`).then(
        (r) => {
          if (!live) return;
          if (r.file.status !== "pending") setOwn(r.file);
          if (r.voice) setOwnVoice(r.voice);
        },
        () => undefined,
      );
    if (listening) void look();
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - started > GIVE_UP_MS) {
        window.clearInterval(timer);
        setLate(true);
        return;
      }
      void look();
    }, EVERY_MS);
    return () => {
      live = false;
      window.clearInterval(timer);
    };
  }, [watchedId, listening, round]);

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

  // Une seule demande d'office par pièce : un échec garde son bouton « Réessayer ».
  const asked = useRef(false);
  const wanted = auto && available && !file;
  useEffect(() => {
    if (!wanted || asked.current) return;
    asked.current = true;
    void ask();
    // `ask` ne dépend que de la pièce, qui ne change pas pendant la vie du composant.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted]);

  const facts = [mediaLabel(media), media.name, sizeLabel(media.size), media.duration ? clock(media.duration) : null]
    .filter(Boolean)
    .join(" · ");
  return (
    <div className={styles.piece}>
      {file?.status === "ready" && <Ready file={file} media={media} about={about} audio={audio} />}
      <p className={styles.facts}>
        {facts}
        {!available && <span className="tiny"> — à ouvrir dans {platform}</span>}
      </p>
      {voice && (
        <VoiceText
          voice={voice}
          entryId={entryId}
          about={about}
          late={late}
          onSeek={
            file?.status === "ready"
              ? (seconds) => {
                  if (!audio.current) return;
                  audio.current.currentTime = seconds;
                  void audio.current.play().catch(() => undefined);
                }
              : null
          }
          onRetry={() => {
            setLate(false);
            setOwnVoice({ ...voice, state: "attente", error: null });
            setRound((r) => r + 1);
          }}
        />
      )}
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

function Ready({ file, media, about, audio }: { file: MediaFile; media: Media; about: string; audio: RefObject<HTMLAudioElement | null> }) {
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
      {!broken && file.kind === "audio" && <Player ref={audio} src={src} label={label} onError={() => setBroken(true)} />}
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
function Player({
  ref,
  src,
  label,
  onError,
}: {
  ref: RefObject<HTMLAudioElement | null>;
  src: string;
  label: string;
  onError: () => void;
}) {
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
