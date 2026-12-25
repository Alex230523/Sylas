import { countryName } from "./countries";
import type { MapColor } from "./map-palette";
import WORLD from "./world-110m.json";

/**
 * La carte des voyages en image (atlas, lot 13) : un fichier SVG autonome —
 * ni police, ni image, ni adresse extérieure — qui s'ouvre partout, s'imprime
 * et se convertit en PNG. Pur.
 *
 * Le fond vient de `world-110m.json` : le contour des pays de Natural Earth
 * (domaine public, échelle 1:110 000 000), au dixième de degré. À cette
 * échelle, les très petits pays (Malte, Monaco, Singapour…) n'ont pas de
 * contour : leurs lieux restent dessinés, leur surface non.
 *
 * La carte ne porte AUCUN nom de lieu ni de voyage : des contours, des points
 * et des comptes. C'est ce qui la rend partageable ; la version expurgée
 * arrondit en plus les positions et retire les lieux non visités.
 */
export type SvgStatus = "visited" | "confirmed" | "planned" | "to_confirm" | "wishlist";
export type SvgPlace = { latitude: number | null; longitude: number | null; countryCode: string | null; status: SvgStatus };
export type SvgFrame = "world" | "places";
export type MapSvgInput = {
  title: string;
  subtitle: string;
  places: readonly SvgPlace[];
  /** Liaisons estimées entre étapes, en [longitude, latitude]. */
  routes: readonly (readonly [number, number][])[];
  colors: Readonly<Record<SvgStatus, MapColor>>;
  frame: SvgFrame;
  footer: string;
};

/** Les couleurs de la palette, dans leur valeur du thème clair : un fichier autonome ne lit pas les jetons de SYLAS. */
export const MAP_COLOR_HEX: Record<MapColor, string> = {
  bleu: "#1d4ed8",
  azur: "#3b82f6",
  violet: "#5b21b6",
  gris: "#5b6472",
  vert: "#047857",
  ambre: "#b45309",
  rose: "#9d174d",
  rouge: "#b91c1c",
};
const INK = "#111827";
const SOFT = "#374151";
const SEA = "#eef2f7";
const LAND = "#d5dbe5";
const PAPER = "#ffffff";

const STATUS_LABELS: Record<SvgStatus, string> = {
  visited: "visité",
  confirmed: "visité, sans date",
  planned: "prévu",
  to_confirm: "à confirmer",
  wishlist: "souhait",
};
const STATUS_ORDER: readonly SvgStatus[] = ["visited", "confirmed", "planned", "to_confirm", "wishlist"];
const HOLLOW: readonly SvgStatus[] = ["planned", "to_confirm", "wishlist"];

const WIDTH = 1600;
const MAP = { x: 40, y: 120, width: 1520, height: 640 };
/** Le monde sans l'Antarctique : la carte entière tient dans le cadre. */
const WORLD_BOX = { west: -180, east: 180, south: -58, north: 84 };

const xml = (value: string) => value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const n = (value: number) => (Math.round(value * 100) / 100).toString();

type Box = { west: number; east: number; south: number; north: number };

/** Le cadre : le monde, ou la zone des lieux (avec une marge, jamais moins de 40° de large) ramenée aux proportions de la carte. */
export function frameBox(places: readonly SvgPlace[], frame: SvgFrame): Box {
  const located = places.filter((p) => p.latitude !== null && p.longitude !== null);
  if (frame === "world" || !located.length) return WORLD_BOX;
  let west = Math.min(...located.map((p) => p.longitude!));
  let east = Math.max(...located.map((p) => p.longitude!));
  let south = Math.min(...located.map((p) => p.latitude!));
  let north = Math.max(...located.map((p) => p.latitude!));
  const margin = Math.max((east - west) * 0.12, (north - south) * 0.12, 2);
  [west, east, south, north] = [west - margin, east + margin, south - margin, north + margin];
  const ratio = MAP.width / MAP.height;
  let width = Math.max(east - west, 40);
  const height = Math.max(north - south, width / ratio);
  width = Math.max(width, height * ratio);
  // Plus large que le monde : autant le montrer en entier.
  if (width >= 360 || height >= WORLD_BOX.north - WORLD_BOX.south) return WORLD_BOX;
  const [cx, cy] = [(west + east) / 2, (south + north) / 2];
  const box = { west: cx - width / 2, east: cx + width / 2, south: cy - height / 2, north: cy + height / 2 };
  // Sans sortir du globe : on glisse le cadre plutôt que de montrer du vide.
  const dx = box.west < -180 ? -180 - box.west : box.east > 180 ? 180 - box.east : 0;
  const dy = box.south < -90 ? -90 - box.south : box.north > 90 ? 90 - box.north : 0;
  return { west: box.west + dx, east: box.east + dx, south: box.south + dy, north: box.north + dy };
}

export function mapSvg(input: MapSvgInput): string {
  const box = frameBox(input.places, input.frame);
  const sx = MAP.width / (box.east - box.west);
  const sy = MAP.height / (box.north - box.south);
  const px = (lng: number) => MAP.x + (lng - box.west) * sx;
  const py = (lat: number) => MAP.y + (box.north - lat) * sy;
  const located = input.places.filter(
    (p): p is SvgPlace & { latitude: number; longitude: number } => p.latitude !== null && p.longitude !== null,
  );

  const visited = new Set<string>();
  const dated = new Set<string>();
  for (const p of input.places) {
    if (!p.countryCode || (p.status !== "visited" && p.status !== "confirmed")) continue;
    visited.add(p.countryCode);
    if (p.status === "visited") dated.add(p.countryCode);
  }
  const fills = { dated: MAP_COLOR_HEX[input.colors.visited], undated: MAP_COLOR_HEX[input.colors.confirmed] };
  const outlines = WORLD as Record<string, string>;
  // Les tracés sont en degrés (x = longitude, y = −latitude) : une seule transformation les met à l'échelle du cadre.
  const transform = `translate(${n(MAP.x - box.west * sx)} ${n(MAP.y + box.north * sy)}) scale(${n(sx)} ${n(sy)})`;
  const land = Object.entries(outlines)
    .map(([code, d]) => {
      const fill = dated.has(code) ? fills.dated : visited.has(code) ? fills.undated : LAND;
      return `<path d="${d}" fill="${fill}"${visited.has(code) ? ' fill-opacity="0.45"' : ""}><title>${xml(countryName(code))}</title></path>`;
    })
    .join("");

  const step = box.east - box.west > 200 ? 30 : box.east - box.west > 70 ? 10 : 5;
  const grid: string[] = [];
  for (let lng = Math.ceil(box.west / step) * step; lng <= box.east; lng += step)
    grid.push(`<line x1="${n(px(lng))}" y1="${MAP.y}" x2="${n(px(lng))}" y2="${MAP.y + MAP.height}"/>`);
  for (let lat = Math.ceil(box.south / step) * step; lat <= box.north; lat += step)
    grid.push(`<line x1="${MAP.x}" y1="${n(py(lat))}" x2="${MAP.x + MAP.width}" y2="${n(py(lat))}"/>`);

  const routes = input.routes
    .filter((line) => line.length >= 2)
    .map((line) => `<polyline points="${line.map(([lng, lat]) => `${n(px(lng))},${n(py(lat))}`).join(" ")}"/>`)
    .join("");
  // Les lieux visités par-dessus les autres : ce sont eux qu'on regarde.
  const points = [...STATUS_ORDER]
    .reverse()
    .flatMap((status) => located.filter((p) => p.status === status))
    .map((p) => {
      const color = MAP_COLOR_HEX[input.colors[p.status]];
      return `<circle cx="${n(px(p.longitude))}" cy="${n(py(p.latitude))}" r="5" fill="${HOLLOW.includes(p.status) ? PAPER : color}" stroke="${color}" stroke-width="2"/>`;
    })
    .join("");

  const counts = STATUS_ORDER.map((status) => ({ status, count: input.places.filter((p) => p.status === status).length })).filter(
    (c) => c.count > 0,
  );
  let cursor = MAP.x;
  const legend = counts
    .map(({ status, count }) => {
      const color = MAP_COLOR_HEX[input.colors[status]];
      const label = `${count} ${STATUS_LABELS[status]}`;
      const item = `<circle cx="${cursor + 8}" cy="812" r="6" fill="${HOLLOW.includes(status) ? PAPER : color}" stroke="${color}" stroke-width="2"/><text x="${cursor + 22}" y="818">${xml(label)}</text>`;
      cursor += 40 + label.length * 11;
      return item;
    })
    .join("");
  const summary = `${visited.size} pays visité${visited.size > 1 ? "s" : ""}`;
  const description =
    `${summary}. ${counts.map((c) => `${c.count} ${STATUS_LABELS[c.status]}`).join(", ") || "Aucun lieu"}. ${input.routes.length ? "Les traits en pointillés relient les étapes d'un voyage, à vol d'oiseau." : ""}`.trim();

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} 880" width="${WIDTH}" height="880" role="img" font-family="system-ui, -apple-system, 'Segoe UI', sans-serif" fill="${INK}">
<title>${xml(input.title)}</title>
<desc>${xml(description)}</desc>
<rect width="${WIDTH}" height="880" fill="${PAPER}"/>
<text x="${MAP.x}" y="62" font-size="40" font-weight="700">${xml(input.title)}</text>
<text x="${MAP.x}" y="96" font-size="20" fill="${SOFT}">${xml(input.subtitle)}</text>
<text x="${MAP.x + MAP.width}" y="62" font-size="28" font-weight="700" text-anchor="end">${xml(summary)}</text>
<clipPath id="cadre"><rect x="${MAP.x}" y="${MAP.y}" width="${MAP.width}" height="${MAP.height}" rx="12"/></clipPath>
<g clip-path="url(#cadre)">
<rect x="${MAP.x}" y="${MAP.y}" width="${MAP.width}" height="${MAP.height}" fill="${SEA}"/>
<g stroke="${PAPER}" stroke-width="1" opacity="0.9">${grid.join("")}</g>
<g transform="${transform}" stroke="${PAPER}" stroke-width="${n(1 / sx)}" stroke-linejoin="round">${land}</g>
<g fill="none" stroke="${SOFT}" stroke-width="1.5" stroke-dasharray="6 5">${routes}</g>
<g>${points}</g>
</g>
<g font-size="20">${legend}</g>
<text x="${MAP.x}" y="856" font-size="15" fill="${SOFT}">${xml(input.footer)}</text>
</svg>
`;
}
