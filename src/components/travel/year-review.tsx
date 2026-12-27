"use client";

import Link from "@/components/link";
import { useEffect, useRef, useState } from "react";
import type { ReviewSequence, ReviewSequenceId } from "@/domains/travel/year-review";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Mon année en voyages » (atlas, fonction E), version animée : une séquence
 * à la fois, lecture et pause, précédent et suivant, vitesse, plein écran,
 * flèches du clavier et glissement du doigt. La version statique, complète et
 * imprimable, est sous ce bloc : rien n'est réservé à l'animation.
 */
const SPEEDS = [1, 2] as const;
const STEP_MS = 7000;

export function YearReviewPlayer({ title, sequences }: { title: string; sequences: ReviewSequence[] }) {
  const frame = useRef<HTMLDivElement>(null);
  const touch = useRef<number | null>(null);
  const [index, setIndex] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const last = sequences.length - 1;

  useEffect(() => {
    if (!playing) return;
    const timer = window.setInterval(() => {
      setIndex((current) => {
        if (current >= last) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    }, STEP_MS / speed);
    return () => window.clearInterval(timer);
  }, [playing, speed, last]);

  const go = (next: number) => {
    setPlaying(false);
    setIndex(Math.max(0, Math.min(last, next)));
  };
  const sequence = sequences[index];
  if (!sequence) return null;

  return (
    <div
      ref={frame}
      className="stack review-frame"
      role="group"
      aria-roledescription="diaporama"
      aria-label={title}
      tabIndex={0}
      onKeyDown={(event) => {
        if (event.key === "ArrowRight") go(index + 1);
        else if (event.key === "ArrowLeft") go(index - 1);
      }}
      onPointerDown={(event) => {
        if (event.pointerType === "touch") touch.current = event.clientX;
      }}
      onPointerUp={(event) => {
        if (touch.current === null) return;
        const moved = event.clientX - touch.current;
        touch.current = null;
        if (Math.abs(moved) > 60) go(index + (moved < 0 ? 1 : -1));
      }}
    >
      <div aria-live={playing ? "off" : "polite"} className="stack" style={{ gap: 8, minHeight: "14rem" }}>
        <p className="mono tiny" style={{ margin: 0 }}>
          {sequence.number} / {String(sequences.length).padStart(2, "0")}
        </p>
        <p className="big" style={{ margin: 0 }}>
          {sequence.title}
        </p>
        {sequence.lines.map((line, i) => (
          <p key={i} style={{ margin: 0 }}>
            {line}
          </p>
        ))}
        {sequence.items.length > 0 && (
          <ul className="list" style={{ gap: 2, columns: "18rem" }}>
            {sequence.items.slice(0, 24).map((item, i) => (
              <li key={i}>
                {item.href ? <Link href={item.href}>{item.label}</Link> : item.label}
                {item.detail && <span className="tiny soft"> · {item.detail}</span>}
              </li>
            ))}
          </ul>
        )}
        {sequence.items.length > 24 && <p className="tiny soft">La suite est dans la version complète, plus bas.</p>}
      </div>
      <div className="cluster">
        <button
          type="button"
          className="btn primary"
          onClick={() => (playing ? setPlaying(false) : (index >= last && setIndex(0), setPlaying(true)))}
        >
          {playing ? "Pause" : "Lire"}
        </button>
        <button type="button" className="btn" onClick={() => go(index - 1)} disabled={index === 0}>
          Précédent
        </button>
        <button type="button" className="btn" onClick={() => go(index + 1)} disabled={index === last}>
          Suivant
        </button>
        <label className="field">
          <span>Vitesse</span>
          <select className="select" value={speed} onChange={(e) => setSpeed(Number(e.currentTarget.value) as (typeof SPEEDS)[number])}>
            {SPEEDS.map((v) => (
              <option key={v} value={v}>
                ×{v}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          className="btn"
          onClick={() =>
            void (document.fullscreenElement ? document.exitFullscreen() : frame.current?.requestFullscreen?.())?.catch(() => undefined)
          }
        >
          Plein écran
        </button>
      </div>
    </div>
  );
}

/** Les choix d'Alex : ordre, séquences montrées, titre, conclusion. Gardés à part du contenu, donc conservés à chaque recalcul. */
/** "auto" | "none" | identifiant d'un voyage → ce que la route attend. */
const coverChoice = (value: string) =>
  value === "none" ? { coverTripId: null, coverHidden: true } : { coverTripId: value === "auto" ? null : value, coverHidden: false };

export function YearReviewSettings({
  year,
  sequences,
  hidden,
  title,
  conclusion,
  covers,
  cover,
  coverNote,
}: {
  year: number;
  sequences: { id: ReviewSequenceId; title: string }[];
  hidden: ReviewSequenceId[];
  title: string | null;
  conclusion: string | null;
  /** Voyages de l'année qui ont une photo de couverture. */
  covers: { tripId: string; title: string }[];
  /** "auto", "none", ou l'identifiant du voyage choisi. */
  cover: string;
  /** Pourquoi il n'y a rien à choisir (Immich pas branché, aucune photo) ; null sinon. */
  coverNote: string | null;
}) {
  const { busy, error, notice, run } = useAction();
  const [order, setOrder] = useState(sequences);
  const [off, setOff] = useState(hidden);
  const move = (index: number, by: number) => {
    const next = [...order];
    const [item] = next.splice(index, 1);
    next.splice(index + by, 0, item!);
    setOrder(next);
  };
  return (
    <form
      className="stack"
      onSubmit={submitHandler((data) =>
        run(
          () =>
            api(`/api/voyages/bilan/${year}`, {
              method: "PUT",
              body: {
                order: order.map((s) => s.id),
                hidden: off,
                title: String(data.get("title") ?? ""),
                conclusion: String(data.get("conclusion") ?? ""),
                // Sans liste de choix (Immich pas branché, aucune photo), rien n'est envoyé : le choix gardé ne bouge pas.
                ...(data.has("cover") ? coverChoice(String(data.get("cover"))) : {}),
              },
            }),
          "Bilan réglé : tes choix sont gardés à chaque recalcul.",
        ),
      )}
    >
      <ol className="list" style={{ gap: 4 }}>
        {order.map((s, index) => (
          <li key={s.id} className="row" style={{ flexWrap: "wrap" }}>
            <label className="row" style={{ justifyContent: "flex-start", gap: 8 }}>
              <input
                type="checkbox"
                checked={!off.includes(s.id)}
                onChange={(e) => setOff(e.currentTarget.checked ? off.filter((id) => id !== s.id) : [...off, s.id])}
              />
              <span>{s.title}</span>
            </label>
            <span className="cluster">
              <button type="button" className="btn small" disabled={index === 0} onClick={() => move(index, -1)}>
                Monter<span className="sr"> {s.title}</span>
              </button>
              <button type="button" className="btn small" disabled={index === order.length - 1} onClick={() => move(index, 1)}>
                Descendre<span className="sr"> {s.title}</span>
              </button>
            </span>
          </li>
        ))}
      </ol>
      <label className="field">
        <span>Titre du bilan</span>
        <input className="input" name="title" maxLength={200} defaultValue={title ?? ""} placeholder={`Mon année ${year} en voyages`} />
      </label>
      {coverNote ? (
        <p className="tiny soft" style={{ margin: 0 }}>
          Couverture : {coverNote}
        </p>
      ) : (
        <label className="field">
          <span>Photo de couverture</span>
          <select className="select" name="cover" defaultValue={cover}>
            <option value="auto">Automatique (le voyage aux photos favorites les plus nombreuses)</option>
            <option value="none">Aucune</option>
            {covers.map((c) => (
              <option key={c.tripId} value={c.tripId}>
                Celle du voyage « {c.title} »
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field">
        <span>Ta conclusion (ajoutée à la dernière séquence)</span>
        <textarea className="input" name="conclusion" rows={3} maxLength={2000} defaultValue={conclusion ?? ""} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer mes choix
        </button>
      </div>
    </form>
  );
}
