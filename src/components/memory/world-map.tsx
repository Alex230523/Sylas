"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";

/**
 * Grande carte des lieux (lot 6, ADR 0030) : MapLibre GL et un fond de carte
 * Protomaps (PMTiles) posé SUR LE NAS — aucune tuile, police ni icône ne part
 * chercher un serveur extérieur, et la carte marche sans Internet.
 *
 * Les fichiers viennent de /api/carte/… (session exigée) ; le « worker » de
 * MapLibre est une copie servie par SYLAS (/carte/), ce que la politique de
 * sécurité du contenu autorise (worker-src 'self'). Les pins sont des boutons
 * (clavier, lecteur d'écran) ; la liste sous la carte reste l'équivalent texte.
 */
export type MapPinView = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  visited: boolean;
  detail: string;
  href: string;
};

function popupContent(pin: MapPinView): HTMLElement {
  // Texte seulement (textContent) : un nom de lieu tiré des photos ne peut pas injecter de HTML.
  const box = document.createElement("div");
  const title = document.createElement("strong");
  title.textContent = pin.name;
  const detail = document.createElement("p");
  detail.className = "tiny soft";
  detail.style.margin = "4px 0";
  detail.textContent = pin.detail;
  const link = document.createElement("a");
  link.href = pin.href;
  link.textContent = "Ouvrir";
  box.append(title, detail, link);
  return box;
}

export function WorldMap({ pins }: { pins: MapPinView[] }) {
  const container = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    let cleanup = () => {};
    (async () => {
      const [maplibre, pmtiles, basemaps] = await Promise.all([import("maplibre-gl"), import("pmtiles"), import("@protomaps/basemaps")]);
      if (cancelled || !container.current) return;
      maplibre.setWorkerUrl("/carte/maplibre-gl-worker.mjs");
      const protocol = new pmtiles.Protocol();
      maplibre.addProtocol("pmtiles", protocol.tile);
      const origin = window.location.origin;
      const map = new maplibre.Map({
        container: container.current,
        style: {
          version: 8,
          glyphs: `${origin}/api/carte/fonts/{fontstack}/{range}.pbf`,
          sprite: `${origin}/api/carte/sprites/v4/dark`,
          sources: {
            protomaps: {
              type: "vector",
              url: `pmtiles://${origin}/api/carte/monde.pmtiles`,
              attribution: "© OpenStreetMap · Protomaps",
            },
          },
          layers: basemaps.layers("protomaps", basemaps.namedFlavor("light"), { lang: "fr" }),
        },
        center: [4.35, 50.85],
        zoom: 1.4,
        attributionControl: { compact: true },
      });
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      for (const pin of pins) {
        const element = document.createElement("button");
        element.type = "button";
        element.className = "map-pin";
        if (!pin.visited) element.dataset.planned = "";
        element.setAttribute("aria-label", `${pin.name}${pin.visited ? "" : " (prévu)"}`);
        new maplibre.Marker({ element })
          .setLngLat([pin.longitude, pin.latitude])
          .setPopup(new maplibre.Popup({ offset: 14, closeButton: true }).setDOMContent(popupContent(pin)))
          .addTo(map);
      }
      if (pins.length > 1) {
        const bounds = new maplibre.LngLatBounds();
        for (const pin of pins) bounds.extend([pin.longitude, pin.latitude]);
        map.fitBounds(bounds, { padding: 60, maxZoom: 6, duration: 0 });
      } else if (pins.length === 1) {
        map.jumpTo({ center: [pins[0]!.longitude, pins[0]!.latitude], zoom: 5 });
      }
      cleanup = () => {
        map.remove();
        maplibre.removeProtocol("pmtiles");
      };
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [pins]);

  if (failed) {
    return (
      <p role="alert" className="alert" data-tone="warning">
        La carte n&apos;a pas pu s&apos;afficher sur cet appareil (WebGL indisponible ?). La liste des lieux reste ci-dessous.
      </p>
    );
  }
  return <div ref={container} className="map-frame" role="region" aria-label="Carte des lieux visités et prévus" />;
}
