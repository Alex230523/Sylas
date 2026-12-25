import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { coversWorld, MAP_FONTS, MAP_SPRITES, mapSetup, readPmtilesHeader } from "@/domains/travel/map-setup";

/** Installation guidée du fond de carte : en-têtes fabriqués et dossiers temporaires, aucun vrai fond. */
type Shape = { world?: boolean; maxZoom?: number; vector?: boolean; tileBytes?: number; version?: number };

/** Un en-tête PMTiles version 3 (127 octets) : sections bout à bout, zone en dix-millionièmes de degré. */
function header({ world = true, maxZoom = 8, vector = true, tileBytes = 1000, version = 3 }: Shape = {}): Buffer {
  const bytes = Buffer.alloc(127);
  bytes.write("PMTiles", 0, "latin1");
  bytes[7] = version;
  const sections: [number, number][] = [
    [127, 50],
    [177, 20],
    [197, 0],
    [197, tileBytes],
  ];
  sections.forEach(([offset, length], i) => {
    bytes.writeBigUInt64LE(BigInt(offset), 8 + i * 16);
    bytes.writeBigUInt64LE(BigInt(length), 16 + i * 16);
  });
  bytes[99] = vector ? 1 : 2;
  bytes[100] = 0;
  bytes[101] = maxZoom;
  const [w, s, e, n] = world ? [-180, -85.05, 180, 85.05] : [11.22, 43.74, 11.29, 43.79];
  [w, s, e, n].forEach((v, i) => bytes.writeInt32LE(Math.round(v * 1e7), 102 + i * 4));
  return bytes;
}
const whole = (shape: Shape = {}) => Buffer.concat([header(shape), Buffer.alloc(70 + (shape.tileBytes ?? 1000))]);

const dirs: string[] = [];
async function folder(options: { map?: Buffer | null; fonts?: readonly string[]; sprites?: readonly string[]; name?: string } = {}) {
  const dir = await mkdtemp(path.join(tmpdir(), "sylas-fond-"));
  dirs.push(dir);
  if (options.map !== null) await writeFile(path.join(dir, options.name ?? "monde.pmtiles"), options.map ?? whole());
  for (const font of options.fonts ?? MAP_FONTS) {
    await mkdir(path.join(dir, "fonts", font), { recursive: true });
    await writeFile(path.join(dir, "fonts", font, "0-255.pbf"), "x");
  }
  const sprites = options.sprites ?? MAP_SPRITES;
  if (sprites.length) await mkdir(path.join(dir, "sprites", "v4"), { recursive: true });
  for (const sprite of sprites) await writeFile(path.join(dir, "sprites", "v4", sprite), "x");
  return dir;
}
const states = async (dir: string | undefined) => Object.fromEntries((await mapSetup(dir)).checks.map((c) => [c.id, c.state]));

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

describe("en-tête du fond de carte", () => {
  it("lit les niveaux de zoom, la zone et la taille attendue", () => {
    const reading = readPmtilesHeader(header({ maxZoom: 9, tileBytes: 5000 }));
    if ("error" in reading) throw new Error(reading.error);
    expect(reading.header).toMatchObject({ minZoom: 0, maxZoom: 9, vector: true });
    expect(reading.header.bounds[0]).toBeCloseTo(-180);
    expect(reading.header.bounds[3]).toBeCloseTo(85.05);
    expect(reading.expectedBytes).toBe(5197);
    expect(coversWorld(reading.header)).toBe(true);
  });

  it("refuse un fichier trop court, un autre format, une autre version", () => {
    expect(readPmtilesHeader(Buffer.from("PMTiles"))).toEqual({ error: "fichier trop court pour être un fond de carte" });
    expect(readPmtilesHeader(Buffer.alloc(127, 65))).toEqual({ error: "ce n'est pas un fichier PMTiles" });
    expect(readPmtilesHeader(header({ version: 2 }))).toEqual({ error: "version 2 de PMTiles : la version 3 est attendue" });
  });

  it("une région n'est pas le monde", () => {
    const reading = readPmtilesHeader(header({ world: false }));
    expect("header" in reading && coversWorld(reading.header)).toBe(false);
  });
});

describe("ce que SYLAS trouve dans le dossier", () => {
  it("tout est là : prêt, avec le zoom et le poids lus dans le fichier", async () => {
    const setup = await mapSetup(await folder());
    expect(setup.ready).toBe(true);
    expect(setup.checks.map((c) => c.state)).toEqual(["ok", "ok", "ok", "ok"]);
    expect(setup.checks.every((c) => c.fix === null)).toBe(true);
    expect(setup.checks[1]!.found).toMatch(/niveaux de zoom 0 à 8, monde entier\.$/);
    expect(setup.header?.maxZoom).toBe(8);
  });

  it("pas de dossier réglé, ou dossier absent : dit quoi créer", async () => {
    expect(await states(undefined)).toEqual({ folder: "missing" });
    const gone = await mapSetup(path.join(tmpdir(), "sylas-fond-absent-xyz"));
    expect(gone.ready).toBe(false);
    expect(gone.checks[0]).toMatchObject({ state: "missing", fix: expect.stringContaining("mkdir -p data/carte") });
  });

  it("fond absent ou mal nommé", async () => {
    expect((await states(await folder({ map: null }))).basemap).toBe("missing");
    const renamed = await mapSetup(await folder({ name: "world.pmtiles" }));
    expect(renamed.checks[1]).toMatchObject({ state: "missing", fix: expect.stringContaining("exactement monde.pmtiles") });
    expect(renamed.ready).toBe(false);
  });

  it("téléchargement interrompu : le fichier est plus court que ce que dit son en-tête", async () => {
    const cut = await mapSetup(await folder({ map: whole({ tileBytes: 4_000_000 }).subarray(0, 2_000_000) }));
    expect(cut.checks[1]!.state).toBe("invalid");
    expect(cut.checks[1]!.found).toBe("2 Mo sur 4 Mo attendus : le fichier est incomplet.");
    expect(cut.ready).toBe(false);
  });

  it("un autre fichier sous le bon nom, un fond en images", async () => {
    const other = await mapSetup(await folder({ map: Buffer.alloc(500, 66) }));
    expect(other.checks[1]).toMatchObject({ state: "invalid", found: expect.stringContaining("ce n'est pas un fichier PMTiles") });
    const raster = await mapSetup(await folder({ map: whole({ vector: false }) }));
    expect(raster.checks[1]!.state).toBe("invalid");
    expect(raster.ready).toBe(false);
  });

  it("un fond régional : utilisable, mais signalé", async () => {
    const region = await mapSetup(await folder({ map: whole({ world: false, maxZoom: 15 }) }));
    expect(region.checks[1]).toMatchObject({ state: "warning", found: expect.stringContaining("ne couvre qu'une région") });
    expect(region.ready).toBe(true);
  });

  it("polices et icônes : nomme ce qui manque", async () => {
    const partial = await mapSetup(await folder({ fonts: ["Noto Sans Regular"], sprites: ["dark.json", "dark.png"] }));
    expect(partial.checks[2]).toMatchObject({ state: "invalid", found: "Manquent : Noto Sans Medium, Noto Sans Italic." });
    expect(partial.checks[3]).toMatchObject({ state: "invalid", found: "Manquent dans sprites/v4/ : dark@2x.json, dark@2x.png." });
    expect(partial.ready).toBe(false);
    expect(await states(await folder({ fonts: [], sprites: [] }))).toMatchObject({ fonts: "missing", sprites: "missing" });
  });

  it("icônes copiées un niveau trop haut : le dit", async () => {
    const dir = await folder({ sprites: [] });
    await mkdir(path.join(dir, "sprites"), { recursive: true });
    await writeFile(path.join(dir, "sprites", "dark.json"), "x");
    expect((await mapSetup(dir)).checks[3]!.found).toBe("Un dossier sprites/ existe, mais pas sprites/v4/ avec le thème « dark ».");
  });
});
