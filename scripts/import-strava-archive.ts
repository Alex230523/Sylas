/**
 * npm run import:strava — importe les randonnées de l'archive Strava d'Alex
 * (section Trek de Sport, 17 décembre 2026). Pas à pas :
 * docs/runbooks/importer-archive-strava.md.
 *
 *   npm run import:strava -- --dossier <archive dézippée> [--sports hiking,walking] [--appliquer]
 *
 * Sans --appliquer, c'est un ESSAI : le script compte ce qu'il importerait
 * (activités, traces lisibles), sans rien écrire. Rejouable : une activité
 * déjà importée est mise à jour, jamais doublée ; une randonnée déjà venue
 * d'Apple Santé reçoit la trace et l'identifiant Strava.
 *
 * C'est l'archive de ses propres données (pas l'API Strava) : rien ne part
 * sur le réseau, et la règle des 7 jours de l'API ne s'applique pas (ADR 0028).
 */
import { readFile, realpath } from "node:fs/promises";
import path from "node:path";
import { parseArgs } from "node:util";
import { createPool } from "../src/lib/db";
import { databaseUrl, encryptionKeyring } from "../src/lib/env";
import { SPORT_IDS, sportLabel, type Sport } from "../src/domains/sport/format";
import { parseActivitiesCsv, type StravaArchiveActivity } from "../src/domains/sport/strava-archive";
import { parseTrackFile, type TrackPoint } from "../src/domains/sport/tracks";
import { importStravaArchive } from "../src/domains/sport/treks";

const { values } = parseArgs({
  options: {
    dossier: { type: "string" },
    sports: { type: "string", default: "hiking" },
    appliquer: { type: "boolean", default: false },
  },
});

async function main() {
  if (!values.dossier) throw new Error("--dossier manquant : le dossier de l'archive Strava dézippée (celui qui contient activities.csv)");
  const root = await realpath(values.dossier);
  const sports = values.sports.split(",").map((s) => s.trim()) as Sport[];
  const unknown = sports.filter((s) => !(SPORT_IDS as readonly string[]).includes(s));
  if (unknown.length) throw new Error(`sport inconnu : ${unknown.join(", ")} (possibles : ${SPORT_IDS.join(", ")})`);

  const csv = await readFile(path.join(root, "activities.csv"), "utf8");
  const { activities, skipped, ignored } = parseActivitiesCsv(csv, { sports });
  console.log(
    `${activities.length} activité(s) retenue(s) (${sports.map(sportLabel).join(", ")}) ; ${skipped} d'un autre sport ; ${ignored} ligne(s) illisible(s).`,
  );

  const entries: { activity: StravaArchiveActivity; points: TrackPoint[] | null }[] = [];
  let withTrack = 0;
  let unreadable = 0;
  for (const activity of activities) {
    let points: TrackPoint[] | null = null;
    if (activity.filename) {
      const file = path.resolve(root, activity.filename);
      // Le nom vient du CSV : on refuse tout ce qui sortirait du dossier de l'archive.
      if (!file.startsWith(`${root}${path.sep}`)) throw new Error(`chemin refusé : ${activity.filename}`);
      try {
        points = parseTrackFile(file, new Uint8Array(await readFile(file)));
      } catch {
        points = null;
      }
      if (points && points.length >= 2) withTrack++;
      else unreadable++;
    }
    entries.push({ activity, points: points && points.length >= 2 ? points : null });
  }
  console.log(
    `Traces : ${withTrack} lue(s), ${unreadable} illisible(s) ou vide(s), ${activities.length - withTrack - unreadable} sans fichier.`,
  );

  if (!values.appliquer) {
    for (const { activity, points } of entries.slice(0, 15)) {
      const km = activity.distanceM ? `${(activity.distanceM / 1000).toFixed(1).replace(".", ",")} km` : "—";
      console.log(`  ${activity.startedAt.toISOString().slice(0, 10)}  ${activity.name}  ${km}${points ? "  (trace)" : ""}`);
    }
    if (entries.length > 15) console.log(`  … et ${entries.length - 15} autre(s).`);
    console.log("\nEssai seulement : relancer avec --appliquer pour importer.");
    return;
  }

  const pool = createPool({ connectionString: databaseUrl(), applicationName: "sylas-import-strava", max: 2 });
  const keyring = encryptionKeyring();
  const total = { created: 0, updated: 0, merged: 0, tracks: 0 };
  try {
    // Par paquets de 50 : un paquet est une transaction, et une erreur n'efface pas ce qui est déjà passé.
    for (let i = 0; i < entries.length; i += 50) {
      const result = await importStravaArchive(pool, keyring, entries.slice(i, i + 50), "owner");
      for (const key of Object.keys(total) as (keyof typeof total)[]) total[key] += result[key];
    }
  } finally {
    await pool.end();
  }
  console.log(
    `Import terminé : ${total.created} créée(s), ${total.merged} rapprochée(s) d'une séance d'Apple Santé, ${total.updated} mise(s) à jour ; ${total.tracks} trace(s) enregistrée(s).`,
  );
}

main().catch((error: unknown) => {
  console.error(`Échec : ${(error as Error).message}`);
  process.exitCode = 1;
});
