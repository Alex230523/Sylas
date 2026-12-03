"use client";

import { useEffect, useRef, useState } from "react";

/**
 * Scanner un code-barres de livre avec la caméra (lot 8, ADR 0034).
 *
 * L'image reste dans le navigateur : ZXing (chargé seulement à l'ouverture)
 * lit le code EAN-13 imprimé au dos du livre, et seul le numéro lu repart
 * vers SYLAS. Caméra arrière de préférence ; l'arrêt coupe la caméra (la
 * diode s'éteint). Sans caméra ou sans permission, on tape l'ISBN.
 */
export function IsbnScanner({ onIsbn }: { onIsbn: (isbn: string) => void }) {
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const video = useRef<HTMLVideoElement>(null);
  const done = useRef(onIsbn);
  useEffect(() => {
    done.current = onIsbn;
  }, [onIsbn]);

  useEffect(() => {
    if (!open || !video.current) return;
    let stop: (() => void) | null = null;
    let cancelled = false;
    (async () => {
      try {
        const [{ BrowserMultiFormatReader }, { BarcodeFormat, DecodeHintType }] = await Promise.all([
          import("@zxing/browser"),
          import("@zxing/library"),
        ]);
        const hints = new Map();
        hints.set(DecodeHintType.POSSIBLE_FORMATS, [BarcodeFormat.EAN_13]);
        const reader = new BrowserMultiFormatReader(hints, { delayBetweenScanAttempts: 150 });
        const controls = await reader.decodeFromConstraints(
          { audio: false, video: { facingMode: { ideal: "environment" } } },
          video.current!,
          (result, _error, ctrl) => {
            const text = result?.getText();
            // Les codes 978/979 sont des livres ; un code de supermarché est ignoré.
            if (text && /^97[89]\d{10}$/.test(text)) {
              ctrl.stop();
              setOpen(false);
              done.current(text);
            }
          },
        );
        if (cancelled) controls.stop();
        else stop = () => controls.stop();
      } catch (e) {
        const name = (e as { name?: string }).name;
        setError(
          name === "NotAllowedError"
            ? "Caméra refusée : autorise-la pour SYLAS dans les réglages du navigateur, ou tape l'ISBN."
            : name === "NotFoundError"
              ? "Aucune caméra sur cet appareil : tape l'ISBN."
              : "La caméra n'a pas pu démarrer : tape l'ISBN.",
        );
        setOpen(false);
      }
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, [open]);

  return (
    <div className="stack" style={{ gap: 8 }}>
      {!open ? (
        <button
          type="button"
          className="btn"
          onClick={() => {
            setError("");
            setOpen(true);
          }}
        >
          Scanner le code-barres
        </button>
      ) : (
        <div className="scanner">
          <video ref={video} muted playsInline aria-label="Image de la caméra : vise le code-barres au dos du livre" />
          <button type="button" className="btn small" onClick={() => setOpen(false)}>
            Arrêter la caméra
          </button>
        </div>
      )}
      {error && (
        <p role="alert" className="alert" data-tone="warning">
          {error}
        </p>
      )}
    </div>
  );
}
