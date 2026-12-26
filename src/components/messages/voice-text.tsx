"use client";

import { useState } from "react";
import { api } from "../use-api";
import type { VoiceState } from "@/domains/messages/transcripts";
import styles from "./media.module.css";

/**
 * Le texte d'un vocal (V7 MSG9, étape 17B) : écrit par le moteur local, jamais présenté comme sûr. Les passages où le
 * moteur doutait sont signalés ; un vocal sans texte dit pourquoi.
 */
const EXCERPT = 320;
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;

const WHY: Partial<Record<VoiceState["state"], string>> = {
  absent: "Vocal non transcrit : aucun moteur local n'est installé.",
  prive: "Vocal non transcrit : cette conversation est privée.",
  exclu: "Vocal non transcrit : cette conversation est exclue.",
  vide: "Vocal écouté : aucune parole reconnue.",
};
const FAILED: Record<NonNullable<VoiceState["error"]>, string> = {
  illisible: "le moteur ne sait pas lire ce son.",
  trop_long: "il dure plus de trente minutes.",
  moteur: "le moteur s'est arrêté en route.",
  delai: "l'écoute a pris trop de temps.",
};

/** Le début du texte, coupé entre deux mots. */
function excerptOf(passages: VoiceState["passages"]) {
  const out: VoiceState["passages"] = [];
  let left = EXCERPT;
  for (const p of passages) {
    if (left <= 0) break;
    out.push(p.text.length > left ? { ...p, text: `${p.text.slice(0, left).replace(/\s+\S*$/, "")}…` } : p);
    left -= p.text.length;
  }
  return out;
}

export function VoiceText({
  voice,
  entryId,
  about,
  late,
  onSeek,
  onRetry,
}: {
  voice: VoiceState;
  entryId: string;
  about: string;
  /** L'écran a cessé d'attendre : le texte viendra à la prochaine ouverture. */
  late: boolean;
  onSeek: ((seconds: number) => void) | null;
  onRetry: () => void;
}) {
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (voice.state === "attente")
    return (
      <p className="tiny" role="status">
        {late ? "Pas encore transcrit : le texte viendra ici." : "Transcription en cours, sans quitter ta machine…"}
      </p>
    );
  if (voice.state !== "pret") {
    const retry = async () => {
      setBusy(true);
      setError("");
      try {
        await api("/api/messages/medias/transcription", { body: { entryId, index: voice.index } });
        onRetry();
      } catch (e) {
        setError((e as Error).message || "La demande n'est pas partie.");
      } finally {
        setBusy(false);
      }
    };
    const mayRetry = voice.hasFile && (voice.state === "vide" || (voice.state === "echec" && voice.error !== "trop_long"));
    return (
      <>
        <p className="tiny" role="status">
          {voice.state === "echec" ? `Vocal non transcrit : ${FAILED[voice.error ?? "moteur"]}` : WHY[voice.state]}
        </p>
        {mayRetry && (
          <button type="button" className={`btn small ${styles.ask}`} disabled={busy} onClick={() => void retry()}>
            Réessayer la transcription<span className="sr"> du vocal {about}</span>
          </button>
        )}
        {error && (
          <p className="tiny" role="alert">
            {error}
          </p>
        )}
      </>
    );
  }
  const unsure = voice.passages.some((p) => p.unsure);
  const long = voice.passages.reduce((n, p) => n + p.text.length, 0) > EXCERPT;
  const excerpt = excerptOf(voice.passages);
  return (
    <div className={styles.transcript} role="group" aria-label={`Transcription du vocal ${about}`}>
      {open ? (
        <ol className={styles.passages}>
          {voice.passages.map((p, i) => (
            <li key={i}>
              {p.start !== null &&
                (onSeek ? (
                  <button type="button" className={styles.instant} onClick={() => onSeek(p.start!)}>
                    <span className="sr">Écouter à </span>
                    {clock(p.start)}
                  </button>
                ) : (
                  <span className="tiny mono">{clock(p.start)}</span>
                ))}
              <Words text={p.text} unsure={p.unsure} />
            </li>
          ))}
        </ol>
      ) : (
        <p>
          {excerpt.map((p, i) => (
            <span key={i}>
              {i > 0 && " "}
              <Words text={p.text} unsure={p.unsure} />
            </span>
          ))}
        </p>
      )}
      <p className="tiny">
        Transcription automatique, elle peut se tromper.
        {unsure && " Les passages soulignés sont incertains."}
      </p>
      {(long || voice.passages.length > 1) && (
        <button type="button" className={styles.more} aria-expanded={open} onClick={() => setOpen(!open)}>
          {open ? "Réduire" : long ? "Tout lire, avec les instants" : "Voir les instants"}
          <span className="sr"> du vocal {about}</span>
        </button>
      )}
    </div>
  );
}

function Words({ text, unsure }: { text: string; unsure: boolean }) {
  if (!unsure) return <span>{text}</span>;
  return (
    <span className={styles.unsure}>
      {text}
      <span className="sr"> (passage incertain)</span>
    </span>
  );
}
