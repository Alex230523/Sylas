"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";

/**
 * Carte des treks (section Trek de Sport) : toutes les traces sur le fond de
 * carte du NAS (même pile que la carte des voyages : MapLibre, Protomaps,
 * rien ne part sur Internet). Centrée sur la Belgique ; survol = nom, date et
 * kilomètres ; clic = la fiche du trek. Les nuits d'un trek de plusieurs
 * jours sont des points verts. La liste sous la carte reste l'équivalent texte.
 */
export type TrekMapLine = {
  entryId: string;
  /** Texte de la bulle : « Tour du Mont Blanc · 3e jour · 18,2 km · 5 mai 2024 ». */
  label: string;
  coordinates: [number, number][];
  /** Couleur du trait (un trek, une couleur) ; le bleu de SYLAS sinon. La couleur ne dit rien seule : la bulle nomme la trace. */
  color?: string;
};
export type TrekMapNight = { entryId: string; label: string; coordinates: [number, number] };

const BELGIUM: [number, number] = [4.47, 50.5];

export function TrekMap({
  lines,
  nights,
  focus,
  onSelect,
  fitAll = false,
  label = "Carte des treks : traces et nuits",
  fallback = "La liste des treks reste ci-dessous.",
  compact = false,
}: {
  lines: TrekMapLine[];
  nights: TrekMapNight[];
  /** Trek à cadrer (bouton « Voir sur la carte » de la liste). */
  focus: string | null;
  onSelect: (entryId: string) => void;
  /** Cadre toutes les traces dès l'ouverture (fiche d'une séance, parcours de course) au lieu de la Belgique. */
  fitAll?: boolean;
  /** Nom de la carte pour un lecteur d'écran. */
  label?: string;
  /** Fin du message quand la carte ne s'affiche pas : où lire la même chose. */
  fallback?: string;
  /** Carte moins haute (fiche d'une séance). */
  compact?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const boundsRef = useRef<typeof import("maplibre-gl").LngLatBounds | null>(null);
  const selectRef = useRef(onSelect);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    selectRef.current = onSelect;
  }, [onSelect]);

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
          // Même planche que la carte des voyages (celle que le runbook dépose sur le NAS).
          sprite: `${origin}/api/carte/sprites/v4/dark`,
          sources: {
            protomaps: { type: "vector", url: `pmtiles://${origin}/api/carte/monde.pmtiles`, attribution: "© OpenStreetMap · Protomaps" },
          },
          layers: basemaps.layers("protomaps", basemaps.namedFlavor("light"), { lang: "fr" }),
        },
        center: BELGIUM,
        zoom: 6.3,
        maxZoom: 16,
        attributionControl: { compact: true },
      });
      mapRef.current = map;
      boundsRef.current = maplibre.LngLatBounds;
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      const hover = new maplibre.Popup({ closeButton: false, closeOnClick: false, offset: 10, className: "trek-tip" });
      map.on("load", () => {
        map.addSource("treks", {
          type: "geojson",
          promoteId: "n",
          data: {
            type: "FeatureCollection",
            features: lines.map((l, n) => ({
              type: "Feature",
              properties: { n, entryId: l.entryId, label: l.label, color: l.color ?? "#1d4ed8" },
              geometry: { type: "LineString", coordinates: l.coordinates },
            })),
          },
        });
        map.addSource("nights", {
          type: "geojson",
          data: {
            type: "FeatureCollection",
            features: nights.map((p) => ({
              type: "Feature",
              properties: { entryId: p.entryId, label: p.label },
              geometry: { type: "Point", coordinates: p.coordinates },
            })),
          },
        });
        // Un trait large et transparent sous la trace : le survol attrape la ligne sans viser au pixel.
        map.addLayer({
          id: "treks-hit",
          type: "line",
          source: "treks",
          paint: { "line-color": "#000", "line-opacity": 0, "line-width": 14 },
        });
        map.addLayer({
          id: "treks-line",
          type: "line",
          source: "treks",
          layout: { "line-cap": "round", "line-join": "round" },
          paint: {
            "line-color": ["get", "color"],
            "line-width": ["case", ["boolean", ["feature-state", "hover"], false], 5, 3],
            "line-opacity": 0.9,
          },
        });
        map.addLayer({
          id: "nights",
          type: "circle",
          source: "nights",
          paint: { "circle-radius": 6, "circle-color": "#047857", "circle-stroke-color": "#ffffff", "circle-stroke-width": 2 },
        });
        let hovered: number | null = null;
        const clearHover = () => {
          if (hovered !== null) map.setFeatureState({ source: "treks", id: hovered }, { hover: false });
          hovered = null;
          hover.remove();
          map.getCanvas().style.cursor = "";
        };
        map.on("mousemove", "treks-hit", (event) => {
          const feature = event.features?.[0];
          if (!feature) return;
          const n = Number(feature.properties.n);
          if (hovered !== n) {
            clearHover();
            hovered = n;
            map.setFeatureState({ source: "treks", id: n }, { hover: true });
          }
          map.getCanvas().style.cursor = "pointer";
          // Texte seulement : un nom d'activité venu de Strava ne peut pas injecter de HTML.
          hover.setLngLat(event.lngLat).setText(String(feature.properties.label)).addTo(map);
        });
        map.on("mouseleave", "treks-hit", clearHover);
        map.on("mousemove", "nights", (event) => {
          const feature = event.features?.[0];
          if (!feature) return;
          map.getCanvas().style.cursor = "pointer";
          hover.setLngLat(event.lngLat).setText(String(feature.properties.label)).addTo(map);
        });
        map.on("mouseleave", "nights", clearHover);
        const all = lines.flatMap((l) => l.coordinates);
        if (fitAll && all.length) {
          const bounds = new maplibre.LngLatBounds();
          for (const c of all) bounds.extend(c);
          map.fitBounds(bounds, { padding: 40, maxZoom: 15, animate: false });
        }
        for (const layer of ["treks-hit", "nights"]) {
          map.on("click", layer, (event) => {
            const id = event.features?.[0]?.properties.entryId;
            if (typeof id === "string") selectRef.current(id);
          });
        }
      });
      cleanup = () => {
        map.remove();
        mapRef.current = null;
        maplibre.removeProtocol("pmtiles");
      };
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      cleanup();
    };
  }, [lines, nights, fitAll]);

  useEffect(() => {
    const map = mapRef.current;
    const Bounds = boundsRef.current;
    if (!focus || !map || !Bounds) return;
    const coordinates = lines.filter((l) => l.entryId === focus).flatMap((l) => l.coordinates);
    if (!coordinates.length) return;
    const bounds = new Bounds();
    for (const c of coordinates) bounds.extend(c);
    map.fitBounds(bounds, { padding: 60, maxZoom: 14 });
  }, [focus, lines]);

  if (failed) {
    return (
      <p role="alert" className="alert" data-tone="warning">
        La carte n&apos;a pas pu s&apos;afficher sur cet appareil (WebGL indisponible ?). {fallback}
      </p>
    );
  }
  return <div ref={container} className={compact ? "map-frame trek-map compact" : "map-frame trek-map"} role="region" aria-label={label} />;
}
