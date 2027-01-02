import sharp from "sharp";
import { createImmichApi, isSupportedVersion } from "../src/connectors/immich/api";

/**
 * Répétition d'une mise à jour d'Immich, sur un Immich jetable (CI, job « Mise à jour d'Immich »). Ne touche ni la base
 * de SYLAS ni la photothèque d'Alex.
 *
 *   preparer                 crée le compte, dépose une photo avec une position, affiche la clé d'API limitée de SYLAS
 *   verifier <majeure>       relit cette photo avec le vrai client de SYLAS, après la mise à jour ou le retour en arrière
 */
const base = process.env.IMMICH_URL ?? "http://127.0.0.1:2283";
const LOGIN = { email: "essai@example.test", password: "mot-de-passe-ci" };
const TAKEN_AT = "2026-07-14T10:00:00.000Z";

async function send<T>(path: string, body: BodyInit, headers: Record<string, string> = {}): Promise<T> {
  const response = await fetch(`${base}/api${path}`, { method: "POST", body, headers });
  if (!response.ok) throw new Error(`${path} : HTTP ${response.status} ${(await response.text()).slice(0, 300)}`);
  return (await response.json()) as T;
}
const json = <T>(path: string, body: unknown, headers: Record<string, string> = {}) =>
  send<T>(path, JSON.stringify(body), { ...headers, "content-type": "application/json" });

async function prepare() {
  await json("/auth/admin-sign-up", { ...LOGIN, name: "Essai" });
  const { accessToken } = await json<{ accessToken: string }>("/auth/login", LOGIN);
  const auth = { authorization: `Bearer ${accessToken}` };
  // Une photo de Bruges : la ville doit être retrouvée par Immich, puis survivre à la mise à jour.
  const photo = await sharp({ create: { width: 640, height: 480, channels: 3, background: "#4a7" } })
    .jpeg()
    .withExif({
      IFD2: { DateTimeOriginal: "2026:07:14 12:00:00" },
      IFD3: { GPSLatitudeRef: "N", GPSLatitude: "51/1 12/1 33/1", GPSLongitudeRef: "E", GPSLongitude: "3/1 13/1 29/1" },
    })
    .toBuffer();
  const form = new FormData();
  form.set("assetData", new Blob([new Uint8Array(photo)], { type: "image/jpeg" }), "essai.jpg");
  form.set("fileCreatedAt", TAKEN_AT);
  form.set("fileModifiedAt", TAKEN_AT);
  await send("/assets", form, auth);
  const key = await json<{ secret: string }>("/api-keys", { name: "SYLAS", permissions: ["asset.read", "asset.view"] }, auth);
  console.log(key.secret);
}

async function verify(major: number) {
  const api = createImmichApi({ baseUrl: base, apiKey: process.env.IMMICH_KEY ?? "" });
  const version = await api.serverVersion();
  if (version.major !== major || !isSupportedVersion(version)) throw new Error(`version inattendue : ${JSON.stringify(version)}`);
  await api.checkAccess();
  // Juste après le dépôt, Immich lit la position et fait la vignette en arrière-plan : on lui laisse deux minutes.
  let seen = "rien";
  for (let attempt = 0; attempt < 24; attempt++) {
    const photos = await api.assetsTakenBetween(new Date("2026-07-01T00:00:00Z"), new Date("2026-08-01T00:00:00Z"));
    const photo = photos[0];
    const image = photo ? await api.thumbnail(photo.id, "preview") : null;
    seen = JSON.stringify({ photos: photos.length, jour: photo?.localDay, ville: photo?.city, vignette: image?.contentType });
    if (photos.length === 1 && photo?.localDay === "2026-07-14" && photo.latitude !== null && photo.city && image) {
      console.log(`Immich ${version.major}.${version.minor}.${version.patch} : ${seen}`);
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 5000));
  }
  throw new Error(`la photo d'essai n'est pas revenue entière : ${seen}`);
}

const [mode, major] = process.argv.slice(2);
if (mode === "preparer") await prepare();
else if (mode === "verifier" && major) await verify(Number(major));
else throw new Error("Usage : rehearse-immich.ts preparer | verifier <version majeure>");
