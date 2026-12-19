"use client";

import { useEffect, useRef, useState } from "react";

/**
 * La photo d'une carte du Hall of Fame (plan unique 17), lue par la route
 * gardée des voyages. Si elle ne vient pas — photo retirée d'Immich, accès
 * refusé, Immich injoignable —, la carte garde son visuel neutre : jamais
 * d'image cassée.
 */
export function HallPhoto({ assetId, kind }: { assetId: string | null; kind: string }) {
  const [failed, setFailed] = useState(false);
  const image = useRef<HTMLImageElement>(null);
  // Une image refusée avant l'hydratation a déjà émis son erreur, que React n'a pas vue : on relit son état.
  useEffect(() => {
    const el = image.current;
    if (el?.complete && el.naturalWidth === 0) setFailed(true);
  }, []);
  if (!assetId || failed)
    return (
      <span className="hall-visual" data-kind={kind} data-failed={failed || undefined} aria-hidden="true">
        {failed ? <span className="hall-visual-note">Photo indisponible</span> : null}
      </span>
    );
  return (
    // eslint-disable-next-line @next/next/no-img-element -- l'image vient d'Immich par une route privée : next/image n'apporte rien ici
    <img
      ref={image}
      className="hall-photo"
      src={`/api/voyages/photos/${assetId}?taille=vignette`}
      alt=""
      loading="lazy"
      decoding="async"
      onError={() => setFailed(true)}
    />
  );
}
