"use client";

import { useEffect, useRef, useState } from "react";
import "maplibre-gl/dist/maplibre-gl.css";

/**
 * Carte de l'atlas à grande échelle : les lieux sont une couche de la carte
 * (et non un bouton par lieu), regroupés tant qu'ils se chevauchent. Elle
 * reste fluide avec dix mille points, là où `WorldMap` (un bouton HTML par
 * pin, accessible au clavier) convient jusqu'à quelques centaines.
 *
 * - Un groupe porte son effectif ; un clic l'ouvre en zoomant. Des repères
 *   exactement superposés ne se séparent jamais : le clic les liste.
 * - Les statuts se distinguent par la couleur ET par la légende écrite ; la
 *   liste sous la carte reste l'équivalent texte, pour le clavier et les
 *   lecteurs d'écran (la couche elle-même n'est pas focalisable).
 * - Les liaisons entre étapes sont en pointillés : estimées, à vol d'oiseau.
 * - Mêmes fichiers locaux que `WorldMap` (/api/carte/…) : rien ne part chez un
 *   tiers. Quand les points changent (relecture), la carte n'est pas refaite :
 *   seule sa source est mise à jour.
 */
export type AtlasStatus = "visited" | "confirmed" | "planned" | "to_confirm" | "wishlist" | "residence" | "encounter" | "trip";
export type AtlasPoint = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  status: AtlasStatus;
  detail: string;
  href: string;
  /** Favori d'Alex : un anneau autour du repère, en plus de son statut. */
  favorite?: boolean;
};
export type AtlasRoute = { id: string; title: string; coordinates: [number, number][] };

export const ATLAS_STATUS_LABELS: Record<AtlasStatus, string> = {
  visited: "visité",
  confirmed: "visité, sans date",
  planned: "prévu",
  to_confirm: "à confirmer",
  wishlist: "souhait",
  residence: "y habite",
  encounter: "rencontré là",
  trip: "voyage commun",
};
/** Les jetons de couleur du design system, lus au montage (une couche de carte ne lit pas les variables CSS). */
const STATUS_TOKENS: Record<AtlasStatus, string> = {
  visited: "--accent",
  confirmed: "--orb-mid",
  planned: "--violet-ink",
  to_confirm: "--muted",
  wishlist: "--warn",
  residence: "--success",
  encounter: "--warn",
  trip: "--violet-ink",
};

const HOLLOW: readonly AtlasStatus[] = ["planned", "to_confirm", "wishlist"];
/** L'anneau d'un favori : un second cercle, donc une forme ; sa couleur ne porte pas le sens à elle seule. */
const FAVORITE_TOKEN = "--warn";

type Feature = { type: "Feature"; geometry: { type: "Point"; coordinates: [number, number] }; properties: Record<string, string> };
const toFeatures = (points: readonly AtlasPoint[]) => ({
  type: "FeatureCollection" as const,
  features: points.map((p): Feature => ({
    type: "Feature",
    geometry: { type: "Point", coordinates: [p.longitude, p.latitude] },
    properties: { id: p.id, name: p.name, status: p.status, detail: p.detail, href: p.href, favorite: p.favorite ? "1" : "" },
  })),
});
const toLines = (routes: readonly AtlasRoute[]) => ({
  type: "FeatureCollection" as const,
  features: routes
    .filter((r) => r.coordinates.length >= 2)
    .map((r) => ({
      type: "Feature" as const,
      geometry: { type: "LineString" as const, coordinates: r.coordinates },
      properties: { id: r.id, title: r.title },
    })),
});

/** Texte seulement (textContent) : un nom de lieu importé ne peut pas injecter de HTML. */
type PopupItem = { name: string; status: string; detail: string; href: string; favorite?: string };
function popupContent(items: PopupItem[], more: number): HTMLElement {
  const box = document.createElement("div");
  for (const item of items) {
    const row = document.createElement("p");
    row.style.margin = "0 0 6px";
    const link = document.createElement("a");
    link.href = item.href;
    link.textContent = item.name;
    const detail = document.createElement("span");
    detail.className = "tiny soft";
    detail.textContent = ` · ${ATLAS_STATUS_LABELS[item.status as AtlasStatus] ?? item.status}${item.detail ? ` · ${item.detail}` : ""}${item.favorite ? " · favori" : ""}`;
    row.append(link, detail);
    box.append(row);
  }
  if (more > 0) {
    const rest = document.createElement("p");
    rest.className = "tiny soft";
    rest.style.margin = "0";
    rest.textContent = `et ${more} autre${more > 1 ? "s" : ""} : agrandis la carte, ou vois la liste.`;
    box.append(rest);
  }
  return box;
}

type MapHandle = {
  setPoints(points: readonly AtlasPoint[]): void;
  setRoutes(routes: readonly AtlasRoute[]): void;
  setGlobe(globe: boolean): void;
  remove(): void;
};

export function AtlasMap({
  points,
  routes = [],
  label,
  refit = false,
  globe = false,
}: {
  points: AtlasPoint[];
  routes?: AtlasRoute[];
  label: string;
  /** Recadrer à chaque changement de points (une liste filtrée) ; sinon le cadre de départ est gardé (une relecture). */
  refit?: boolean;
  /** La Terre en sphère plutôt qu'à plat : mêmes lieux, mêmes groupes. */
  globe?: boolean;
}) {
  const container = useRef<HTMLDivElement>(null);
  const handle = useRef<MapHandle | null>(null);
  const latest = useRef({ points, routes, globe });
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    latest.current = { points, routes, globe };
    handle.current?.setPoints(points);
    handle.current?.setRoutes(routes);
    handle.current?.setGlobe(globe);
  }, [points, routes, globe]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [maplibre, pmtiles, basemaps] = await Promise.all([import("maplibre-gl"), import("pmtiles"), import("@protomaps/basemaps")]);
      const element = container.current;
      if (cancelled || !element) return;
      maplibre.setWorkerUrl("/carte/maplibre-gl-worker.mjs");
      const protocol = new pmtiles.Protocol();
      maplibre.addProtocol("pmtiles", protocol.tile);
      const origin = window.location.origin;
      const css = getComputedStyle(document.documentElement);
      const token = (name: string) => css.getPropertyValue(name).trim() || "#1d4ed8";
      // Atlas, lot 11 : la page peut régler la couleur d'un statut (--atlas-visited…, lues sur la carte elle-même) ;
      // sans réglage, le jeton d'origine.
      const tuned = getComputedStyle(element);
      const statusColor = (status: AtlasStatus) =>
        tuned.getPropertyValue(`--atlas-${status.replace("_", "-")}`).trim() || token(STATUS_TOKENS[status]);
      const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const map = new maplibre.Map({
        container: element,
        style: {
          version: 8,
          glyphs: `${origin}/api/carte/fonts/{fontstack}/{range}.pbf`,
          sprite: `${origin}/api/carte/sprites/v4/dark`,
          sources: {
            protomaps: { type: "vector", url: `pmtiles://${origin}/api/carte/monde.pmtiles`, attribution: "© OpenStreetMap · Protomaps" },
          },
          layers: basemaps.layers("protomaps", basemaps.namedFlavor("light"), { lang: "fr" }),
        },
        center: [4.35, 50.85],
        zoom: 1.4,
        attributionControl: { compact: true },
      });
      map.addControl(new maplibre.NavigationControl({ showCompass: false }), "top-right");
      map.addControl(new maplibre.FullscreenControl(), "top-right");

      const fit = (list: readonly AtlasPoint[]) => {
        if (list.length > 1) {
          const bounds = new maplibre.LngLatBounds();
          for (const p of list) bounds.extend([p.longitude, p.latitude]);
          map.fitBounds(bounds, { padding: 60, maxZoom: 6, duration: 0 });
        } else if (list.length === 1) map.jumpTo({ center: [list[0]!.longitude, list[0]!.latitude], zoom: 5 });
      };

      const statuses = Object.keys(STATUS_TOKENS) as AtlasStatus[];
      const byStatus = (colors: Record<string, string>) =>
        [
          "match",
          ["get", "status"],
          ...Object.entries(colors).flat(),
          token("--accent"),
        ] as unknown as import("maplibre-gl").ExpressionSpecification;
      map.on("load", () => {
        if (cancelled) return;
        map.addSource("routes", { type: "geojson", data: toLines(latest.current.routes) });
        map.addSource("pins", {
          type: "geojson",
          data: toFeatures(latest.current.points),
          cluster: true,
          clusterRadius: 44,
          clusterMaxZoom: 11,
        });
        map.addLayer({
          id: "routes",
          type: "line",
          source: "routes",
          paint: { "line-color": token("--text-soft"), "line-width": 1.5, "line-dasharray": [2, 2] },
        });
        map.addLayer({
          id: "clusters",
          type: "circle",
          source: "pins",
          filter: ["has", "point_count"],
          paint: {
            "circle-color": token("--panel"),
            "circle-stroke-color": token("--accent"),
            "circle-stroke-width": 2,
            "circle-radius": ["step", ["get", "point_count"], 14, 25, 18, 100, 23, 1000, 28],
          },
        });
        map.addLayer({
          id: "cluster-count",
          type: "symbol",
          source: "pins",
          filter: ["has", "point_count"],
          layout: {
            "text-field": ["get", "point_count_abbreviated"],
            "text-font": ["Noto Sans Medium"],
            "text-size": 12,
            "text-allow-overlap": true,
          },
          paint: { "text-color": token("--text") },
        });
        // Sous les points : l'anneau des favoris, plus large que le repère qu'il entoure.
        map.addLayer({
          id: "favorites",
          type: "circle",
          source: "pins",
          filter: ["all", ["!", ["has", "point_count"]], ["==", ["get", "favorite"], "1"]],
          paint: {
            "circle-radius": 11,
            "circle-opacity": 0,
            "circle-stroke-width": 2,
            "circle-stroke-color": token(FAVORITE_TOKEN),
          },
        });
        map.addLayer({
          id: "points",
          type: "circle",
          source: "pins",
          filter: ["!", ["has", "point_count"]],
          paint: {
            "circle-radius": 6,
            "circle-stroke-width": 2,
            "circle-stroke-color": byStatus(Object.fromEntries(statuses.map((status) => [status, statusColor(status)]))),
            // Creux : ni visité ni confirmé (prévu, à confirmer, souhait) — la forme double la couleur.
            "circle-color": byStatus(
              Object.fromEntries(statuses.map((status) => [status, HOLLOW.includes(status) ? token("--panel") : statusColor(status)])),
            ),
          },
        });
        // Pour les tests : la couleur réellement donnée à chaque statut.
        element.dataset.statusColors = statuses.map((status) => `${status}:${statusColor(status)}`).join(" ");
        element.dataset.favoriteColor = token(FAVORITE_TOKEN);
        fit(latest.current.points);

        const source = () => map.getSource("pins") as import("maplibre-gl").GeoJSONSource;
        map.on("click", "clusters", (event) => {
          const feature = event.features?.[0];
          if (!feature || feature.geometry.type !== "Point") return;
          const at = feature.geometry.coordinates as [number, number];
          const clusterId = Number(feature.properties.cluster_id);
          void (async () => {
            const zoom = await source().getClusterExpansionZoom(clusterId);
            // Au-delà du dernier niveau où l'on regroupe, ce sont des repères superposés : on les liste.
            if (zoom > 11.5 || map.getZoom() >= 11) {
              const leaves = await source().getClusterLeaves(clusterId, 12, 0);
              const count = Number(feature.properties.point_count);
              new maplibre.Popup({ offset: 14 })
                .setLngLat(at)
                .setDOMContent(
                  popupContent(
                    leaves.map((l) => l.properties as PopupItem),
                    count - leaves.length,
                  ),
                )
                .addTo(map);
              return;
            }
            if (still) map.jumpTo({ center: at, zoom });
            else map.easeTo({ center: at, zoom, duration: 400 });
          })().catch(() => undefined);
        });
        map.on("click", "points", (event) => {
          const features = event.features ?? [];
          if (!features.length || features[0]!.geometry.type !== "Point") return;
          const seen = new Set<string>();
          const items = features.map((f) => f.properties as PopupItem & { id: string }).filter((p) => !seen.has(p.id) && seen.add(p.id));
          new maplibre.Popup({ offset: 12 })
            .setLngLat(features[0]!.geometry.coordinates as [number, number])
            .setDOMContent(popupContent(items.slice(0, 12), Math.max(0, items.length - 12)))
            .addTo(map);
        });
        for (const layer of ["clusters", "points"]) {
          map.on("mouseenter", layer, () => (map.getCanvas().style.cursor = "pointer"));
          map.on("mouseleave", layer, () => (map.getCanvas().style.cursor = ""));
        }
        // Ce que la carte dessine vraiment, lisible par les tests et les outils : groupes et points visibles.
        map.on("idle", () => {
          const drawn = map.queryRenderedFeatures({ layers: ["clusters"] });
          element.dataset.clusters = String(drawn.length);
          // Où se trouve le plus gros groupe dans le cadre, en pixels : de quoi le viser sans connaître la projection.
          const biggest = drawn
            .filter((f) => f.geometry.type === "Point")
            .sort((x, y) => Number(y.properties.point_count) - Number(x.properties.point_count))[0];
          if (biggest && biggest.geometry.type === "Point") {
            const at = map.project(biggest.geometry.coordinates as [number, number]);
            element.dataset.cluster = `${Math.round(at.x)},${Math.round(at.y)}`;
          } else delete element.dataset.cluster;
          element.dataset.shown = String(
            new Set(map.queryRenderedFeatures({ layers: ["points"] }).map((f) => String(f.properties.id))).size,
          );
          element.dataset.favorites = String(
            new Set(map.queryRenderedFeatures({ layers: ["favorites"] }).map((f) => String(f.properties.id))).size,
          );
          element.dataset.routes = String(map.queryRenderedFeatures({ layers: ["routes"] }).length);
          element.dataset.zoom = map.getZoom().toFixed(1);
        });

        handle.current = {
          setPoints(list) {
            source().setData(toFeatures(list));
            element.dataset.points = String(list.length);
            if (refit) fit(list);
          },
          setRoutes(list) {
            (map.getSource("routes") as import("maplibre-gl").GeoJSONSource).setData(toLines(list));
          },
          setGlobe(on) {
            map.setProjection({ type: on ? "globe" : "mercator" });
            element.dataset.projection = on ? "globe" : "mercator";
          },
          remove() {
            map.remove();
            maplibre.removeProtocol("pmtiles");
          },
        };
        handle.current.setGlobe(latest.current.globe);
        element.dataset.points = String(latest.current.points.length);
        element.dataset.ready = "";
      });
      // Démonté avant la fin du chargement : on nettoie quand même.
      if (!handle.current)
        handle.current = {
          setPoints() {},
          setRoutes() {},
          setGlobe() {},
          remove: () => (map.remove(), maplibre.removeProtocol("pmtiles")),
        };
    })().catch(() => {
      if (!cancelled) setFailed(true);
    });
    return () => {
      cancelled = true;
      handle.current?.remove();
      handle.current = null;
    };
    // La carte se monte une fois ; les points et les liaisons passent ensuite par sa source (premier effet).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (failed) {
    return (
      <p role="alert" className="alert" data-tone="warning">
        La carte n&apos;a pas pu s&apos;afficher sur cet appareil (WebGL indisponible ?). La liste des lieux reste ci-dessous.
      </p>
    );
  }
  const present = [...new Set(points.map((p) => p.status))];
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div ref={container} className="map-frame" role="region" aria-label={label} />
      <ul className="cluster tiny" aria-label="Légende de la carte" style={{ listStyle: "none", padding: 0, margin: 0 }}>
        {present.map((status) => (
          <li key={status}>
            <span className="atlas-key" data-status={status} aria-hidden="true" /> {ATLAS_STATUS_LABELS[status]}
          </li>
        ))}
        {points.some((p) => p.favorite) && (
          <li>
            <span className="atlas-key" data-status="favorite" aria-hidden="true" /> favori (anneau autour du repère)
          </li>
        )}
        <li>
          <span className="atlas-key" data-status="cluster" aria-hidden="true" /> groupe de lieux (son nombre) : clique pour l&apos;ouvrir
        </li>
        {routes.length > 0 && (
          <li>
            <span className="atlas-key" data-status="route" aria-hidden="true" /> liaison estimée entre étapes
          </li>
        )}
      </ul>
    </div>
  );
}
