"use client";

import { useEffect, useRef, useState } from "react";
import { Dialog } from "../dialog";
import { Avatar } from "../hud";
import { Feedback, useAction } from "../use-action";
import { api, upload } from "../use-api";
import styles from "./person-photo.module.css";

/** Côté de l'image envoyée : net sur la fiche (72 px, écran dense), léger dans les listes. */
const SIDE = 384;

/** Dessine le carré choisi. L'image est redessinée ici : ni l'original, ni ses données (lieu, appareil) ne partent. */
function draw(canvas: HTMLCanvasElement, image: HTMLImageElement, position: number) {
  const side = Math.min(image.naturalWidth, image.naturalHeight);
  const x = ((image.naturalWidth - side) * position) / 100;
  const y = ((image.naturalHeight - side) * position) / 100;
  const context = canvas.getContext("2d")!;
  context.fillStyle = "#fff";
  context.fillRect(0, 0, SIDE, SIDE);
  context.drawImage(image, x, y, side, side, 0, 0, SIDE, SIDE);
}

export function PersonPhoto({ personId, name, photo, chosen }: { personId: string; name: string; photo: string | null; chosen: boolean }) {
  const [open, setOpen] = useState(false);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [position, setPosition] = useState(50);
  const canvas = useRef<HTMLCanvasElement>(null);
  const { busy, error, notice, run, setError } = useAction();
  useEffect(() => {
    if (image && canvas.current) draw(canvas.current, image, position);
  }, [image, position]);

  const close = () => {
    setOpen(false);
    setImage(null);
    setError("");
  };
  const choose = async (file: File | undefined) => {
    setError("");
    setImage(null);
    if (!file) return;
    const url = URL.createObjectURL(file);
    try {
      const next = new Image();
      next.src = url;
      await next.decode();
      if (!next.naturalWidth || !next.naturalHeight) throw new Error("vide");
      setPosition(50);
      setImage(next);
    } catch {
      setError("Cette image ne s'ouvre pas ici : choisis un JPEG, un PNG ou un WebP.");
    } finally {
      URL.revokeObjectURL(url);
    }
  };
  const save = () =>
    run(async () => {
      const blob = await new Promise<Blob | null>((done) => canvas.current!.toBlob(done, "image/jpeg", 0.88));
      if (!blob) throw new Error("L'image n'a pas pu être préparée.");
      const body = new FormData();
      body.set("file", new File([blob], "photo.jpg", { type: "image/jpeg" }));
      await upload(`/api/people/${personId}/photo`, body);
    }).then((ok) => ok && close());

  return (
    <>
      <button type="button" className={styles.trigger} onClick={() => setOpen(true)}>
        <Avatar name={name} photo={photo} size={56} />
        <span className="sr">{photo ? `Changer la photo de ${name}` : `Ajouter une photo de ${name}`}</span>
      </button>
      <Dialog open={open} onClose={close} title="Photo" subtitle="Reste dans SYLAS : elle ne change pas tes contacts iCloud.">
        <div className="stack">
          {image ? (
            <>
              <canvas ref={canvas} width={SIDE} height={SIDE} className={styles.preview} role="img" aria-label="Aperçu de la photo" />
              {image.naturalWidth !== image.naturalHeight && (
                <label className="field">
                  <span>Cadrage</span>
                  <input
                    type="range"
                    className={styles.range}
                    min={0}
                    max={100}
                    value={position}
                    onChange={(e) => setPosition(Number(e.target.value))}
                  />
                </label>
              )}
            </>
          ) : (
            <Avatar name={name} photo={photo} size={72} />
          )}
          <label className="field">
            <span>{image ? "Choisir une autre image" : "Choisir une image"}</span>
            <input className="input" type="file" accept="image/*" disabled={busy} onChange={(e) => void choose(e.target.files?.[0])} />
          </label>
          <Feedback error={error} notice={notice} />
          <div className="cluster">
            {image && (
              <button type="button" className="btn primary" disabled={busy} onClick={() => void save()}>
                Enregistrer
              </button>
            )}
            {chosen && !image && (
              <button
                type="button"
                className="btn danger"
                disabled={busy}
                onClick={() =>
                  window.confirm("Retirer cette photo ? Celle d'iCloud, s'il y en a une, reprend sa place.") &&
                  void run(() => api(`/api/people/${personId}/photo`, { method: "DELETE" })).then((ok) => ok && close())
                }
              >
                Retirer la photo
              </button>
            )}
          </div>
        </div>
      </Dialog>
    </>
  );
}
