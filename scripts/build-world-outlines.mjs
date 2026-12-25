/**
 * node scripts/build-world-outlines.mjs <dossier des sources> [fichier de sortie]
 *
 * Fabrique `src/domains/travel/world-110m.json` : le contour de chaque pays, en tracés SVG longitude/latitude
 * au dixième de degré, par code ISO à deux lettres. Sert à la carte des voyages en image (atlas, lot 13).
 *
 * Source : Natural Earth 1:110 000 000 (domaine public), redistribué par le paquet `world-atlas`. Les sources
 * ne sont PAS des dépendances de SYLAS : pour refaire le fichier, dans un dossier à part,
 *   npm install --ignore-scripts world-atlas@2.0.2 topojson-client@3.1.0 i18n-iso-countries@7.14.0
 * puis lancer ce script en lui donnant ce dossier. Deux entités sans code ISO (Chypre du Nord, Somaliland)
 * ne sont pas reprises ; le Kosovo l'est sous XK.
 */
import { writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const source = process.argv[2];
if (!source) {
  console.error("Usage : node scripts/build-world-outlines.mjs <dossier des sources> [fichier de sortie]");
  process.exit(1);
}
const output = process.argv[3] ?? path.join(path.dirname(fileURLToPath(import.meta.url)), "../src/domains/travel/world-110m.json");
const load = createRequire(path.join(path.resolve(source), "package.json"));
const topology = load("world-atlas/countries-110m.json");
const { feature } = load("topojson-client");
const iso = load("i18n-iso-countries");

const round = (value) => Math.round(value * 10) / 10;
const outlines = {};
const skipped = [];
for (const country of feature(topology, topology.objects.countries).features) {
  let code = country.id ? iso.numericToAlpha2(country.id) : null;
  if (!code && country.properties.name === "Kosovo") code = "XK";
  if (!code) {
    skipped.push(country.properties.name);
    continue;
  }
  const polygons = country.geometry.type === "Polygon" ? [country.geometry.coordinates] : country.geometry.coordinates;
  let d = "";
  for (const polygon of polygons) {
    for (const ring of polygon) {
      // Un contour qui franchit le 180e méridien (Russie, Fidji) est coupé là : sans cela, le tracé traverserait
      // toute la carte d'un bord à l'autre.
      const parts = [[]];
      let previous = null;
      for (const [lng, lat] of ring) {
        if (previous !== null && Math.abs(lng - previous) > 180) parts.push([]);
        previous = lng;
        const part = parts[parts.length - 1];
        const point = `${round(lng)},${round(-lat)}`;
        if (part[part.length - 1] !== point) part.push(point);
      }
      // Le début et la fin d'un anneau coupé sont du même côté : on les recolle.
      if (parts.length > 1) parts[0] = parts.pop().concat(parts[0]);
      // Un contour qui fait le tour d'un pôle (l'Antarctique) va d'un bord à l'autre : on le ferme par le pôle,
      // le long du bord de la carte, plutôt que par un trait en travers.
      for (const part of parts) {
        const [x0] = part[0].split(",").map(Number);
        const [x1, y1] = part[part.length - 1].split(",").map(Number);
        if (Math.abs(x1 - x0) > 180) {
          const pole = y1 > 0 ? 90 : -90;
          part.push(`${x1 > 0 ? 180 : -180},${pole}`, `${x1 > 0 ? -180 : 180},${pole}`);
        }
      }
      for (const part of parts) if (part.length >= 3) d += `M${part.join("L")}Z`;
    }
  }
  if (d) outlines[code] = (outlines[code] ?? "") + d;
}
const sorted = Object.fromEntries(
  Object.keys(outlines)
    .sort()
    .map((code) => [code, outlines[code]]),
);
writeFileSync(output, `${JSON.stringify(sorted)}\n`);
console.log(`${Object.keys(sorted).length} pays écrits ; sans code ISO, non repris : ${skipped.join(", ") || "aucun"}.`);
console.log("Remettre en forme : npx prettier --write src/domains/travel/world-110m.json");
