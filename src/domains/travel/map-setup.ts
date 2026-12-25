import { access, stat } from "node:fs/promises";
import path from "node:path";
import { BASE_MAP_FILE, findMapFile, readMapBytes } from "./map-files";

/**
 * Installation guidée du fond de carte (atlas, lot 10) : ce que SYLAS trouve
 * dans le dossier de la carte, fichier par fichier, et ce qu'il reste à faire.
 * Lecture seule : SYLAS ne télécharge rien et n'écrit rien dans ce dossier —
 * aucune requête cartographique ne part sans un geste d'Alex sur sa machine.
 *
 * Le fond est lu par son en-tête (PMTiles version 3, 127 octets) : niveaux de
 * zoom, zone couverte, et la taille que le fichier devrait faire — de quoi
 * reconnaître un téléchargement interrompu sans lire le fichier entier.
 */
export type CheckState = "ok" | "missing" | "invalid" | "warning";
export type MapCheck = {
  id: "folder" | "basemap" | "fonts" | "sprites";
  label: string;
  state: CheckState;
  /** Ce qui a été trouvé, en une phrase. */
  found: string;
  /** Quoi faire, si quelque chose manque. */
  fix: string | null;
};
export type BaseMapHeader = {
  minZoom: number;
  maxZoom: number;
  bounds: [west: number, south: number, east: number, north: number];
  vector: boolean;
};
export type MapSetup = {
  /** Le dossier tel que SYLAS le connaît (dans Docker : /carte, c'est-à-dire deploy/data/carte de la machine). */
  directory: string | null;
  ready: boolean;
  checks: MapCheck[];
  header: BaseMapHeader | null;
  sizeBytes: number | null;
  modified: string | null;
};

/** Les polices que le style de la carte demande (une police absente : des noms de lieux qui ne s'affichent pas). */
export const MAP_FONTS = ["Noto Sans Regular", "Noto Sans Medium", "Noto Sans Italic"] as const;
export const MAP_SPRITES = ["dark.json", "dark.png", "dark@2x.json", "dark@2x.png"] as const;
const HEADER_BYTES = 127;

export type HeaderReading = { header: BaseMapHeader; expectedBytes: number } | { error: string };

/** Lit l'en-tête d'un fichier PMTiles version 3. Pur. */
export function readPmtilesHeader(bytes: Uint8Array): HeaderReading {
  if (bytes.length < HEADER_BYTES) return { error: "fichier trop court pour être un fond de carte" };
  if (new TextDecoder().decode(bytes.subarray(0, 7)) !== "PMTiles") return { error: "ce n'est pas un fichier PMTiles" };
  if (bytes[7] !== 3) return { error: `version ${bytes[7]} de PMTiles : la version 3 est attendue` };
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const u64 = (offset: number) => Number(view.getBigUint64(offset, true));
  const degrees = (offset: number) => view.getInt32(offset, true) / 1e7;
  // Chaque section a son début et sa longueur : la plus lointaine donne la taille attendue.
  const sections = [8, 24, 40, 56].map((offset) => u64(offset) + u64(offset + 8));
  return {
    header: {
      minZoom: bytes[100]!,
      maxZoom: bytes[101]!,
      bounds: [degrees(102), degrees(106), degrees(110), degrees(114)],
      vector: bytes[99] === 1,
    },
    expectedBytes: Math.max(...sections),
  };
}

/** Le fond couvre-t-il le monde entier, ou seulement une région ? */
export const coversWorld = (h: BaseMapHeader) => h.bounds[2] - h.bounds[0] >= 350 && h.bounds[3] - h.bounds[1] >= 150;

const megabytes = (bytes: number) => `${Math.round(bytes / 1_048_576).toLocaleString("fr-BE")} Mo`;

export async function mapSetup(dir: string | undefined): Promise<MapSetup> {
  const checks: MapCheck[] = [];
  const empty = { ready: false, header: null, sizeBytes: null, modified: null };
  if (!dir) {
    checks.push({
      id: "folder",
      label: "Dossier de la carte",
      state: "missing",
      found: "Aucun dossier n'est indiqué à SYLAS.",
      fix: "Avec Docker, le dossier est deploy/data/carte (déjà réglé par compose.yaml). Sans Docker, pose SYLAS_MAP_DIR dans .env.local.",
    });
    return { directory: null, checks, ...empty };
  }
  const root = path.resolve(dir);
  const folder = await stat(root).catch(() => null);
  if (!folder?.isDirectory()) {
    checks.push({
      id: "folder",
      label: "Dossier de la carte",
      state: "missing",
      found: "Le dossier indiqué n'existe pas (ou n'est pas lisible).",
      fix: "Crée-le : « mkdir -p data/carte » dans le dossier deploy/ de la machine, puis relance SYLAS une fois (docker compose up -d web).",
    });
    return { directory: root, checks, ...empty };
  }
  checks.push({ id: "folder", label: "Dossier de la carte", state: "ok", found: "Le dossier existe.", fix: null });

  let header: BaseMapHeader | null = null;
  const file = await findMapFile(root, [BASE_MAP_FILE]);
  if (!file) {
    checks.push({
      id: "basemap",
      label: "Fond de carte (monde.pmtiles)",
      state: "missing",
      found: "Absent, ou sous un autre nom.",
      fix: "Suis l'étape « Le fond de carte » ci-dessous. Le fichier doit s'appeler exactement monde.pmtiles.",
    });
  } else {
    const reading = readPmtilesHeader(await readMapBytes(file, 0, Math.min(file.size, HEADER_BYTES) - 1));
    if ("error" in reading) {
      checks.push({
        id: "basemap",
        label: "Fond de carte (monde.pmtiles)",
        state: "invalid",
        found: `${megabytes(file.size)}, mais illisible : ${reading.error}.`,
        fix: "Refais l'extraction (étape « Le fond de carte ») : le fichier est abîmé ou n'est pas le bon.",
      });
    } else if (file.size < reading.expectedBytes) {
      checks.push({
        id: "basemap",
        label: "Fond de carte (monde.pmtiles)",
        state: "invalid",
        found: `${megabytes(file.size)} sur ${megabytes(reading.expectedBytes)} attendus : le fichier est incomplet.`,
        fix: "Le téléchargement s'est arrêté en route. Refais l'extraction, puis remplace le fichier.",
      });
    } else {
      header = reading.header;
      const zoom = `niveaux de zoom ${header.minZoom} à ${header.maxZoom}`;
      const problem = !header.vector
        ? "ce n'est pas un fond vectoriel : la carte ne saura pas le dessiner"
        : !coversWorld(header)
          ? "il ne couvre qu'une région, pas le monde : les lieux hors de cette zone s'afficheront sur un fond vide"
          : null;
      checks.push({
        id: "basemap",
        label: "Fond de carte (monde.pmtiles)",
        state: !header.vector ? "invalid" : problem ? "warning" : "ok",
        found: `${megabytes(file.size)}, ${zoom}${problem ? ` — ${problem}` : ", monde entier"}.`,
        fix: problem ? "Refais l'extraction sans limite de zone (étape « Le fond de carte »)." : null,
      });
    }
  }

  const present = async (...segments: string[]) => Boolean(await findMapFile(root, segments));
  const missingFonts: string[] = [];
  for (const font of MAP_FONTS) if (!(await present("fonts", font, "0-255.pbf"))) missingFonts.push(font);
  checks.push({
    id: "fonts",
    label: "Polices des étiquettes",
    state: missingFonts.length === 0 ? "ok" : missingFonts.length === MAP_FONTS.length ? "missing" : "invalid",
    found: missingFonts.length === 0 ? `${MAP_FONTS.length} polices trouvées.` : `Manquent : ${missingFonts.join(", ")}.`,
    fix: missingFonts.length
      ? "Copie le dossier fonts/ des basemaps-assets dans le dossier de la carte (étape « Les polices et les icônes »)."
      : null,
  });
  const missingSprites: string[] = [];
  for (const sprite of MAP_SPRITES) if (!(await present("sprites", "v4", sprite))) missingSprites.push(sprite);
  // Un dossier sprites/ sans v4/ : l'archive a été copiée un niveau trop haut ou trop bas.
  const misplaced =
    missingSprites.length === MAP_SPRITES.length &&
    (await access(path.join(root, "sprites")).then(
      () => true,
      () => false,
    ));
  checks.push({
    id: "sprites",
    label: "Icônes",
    state: missingSprites.length === 0 ? "ok" : missingSprites.length === MAP_SPRITES.length ? "missing" : "invalid",
    found:
      missingSprites.length === 0
        ? "Les quatre fichiers du thème sont là."
        : misplaced
          ? "Un dossier sprites/ existe, mais pas sprites/v4/ avec le thème « dark »."
          : `Manquent dans sprites/v4/ : ${missingSprites.join(", ")}.`,
    fix: missingSprites.length
      ? "Copie le dossier sprites/ des basemaps-assets dans le dossier de la carte (étape « Les polices et les icônes »)."
      : null,
  });

  return {
    directory: root,
    ready: checks.every((c) => c.state === "ok" || c.state === "warning"),
    checks,
    header,
    sizeBytes: file?.size ?? null,
    modified: file?.modified.toISOString() ?? null,
  };
}
