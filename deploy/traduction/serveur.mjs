/**
 * Le traducteur local de SYLAS (V7 MSG9, étape 17D, ADR 0067) :
 *   GET  /sante     → { ok, sens }
 *   POST /traduire  { de, vers, textes: [...] } → { textes: [...] }, dans le même ordre.
 *
 * Il n'a pas Internet, n'écrit rien sur le disque et ne note aucun texte. Un seul moteur vit à la fois : changer de langue
 * remplace le processus (une demi-seconde), et il s'arrête après cinq minutes sans demande pour rendre la mémoire.
 */
import { fork } from "node:child_process";
import { createServer } from "node:http";
import { fileURLToPath } from "node:url";
import { SENS } from "./modeles.mjs";

const MOTEUR = process.env.TRADUCTION_MOTEUR ?? fileURLToPath(new URL("./moteur.mjs", import.meta.url));
const REPOS_MS = Number(process.env.TRADUCTION_REPOS_MS ?? 5 * 60_000);
const DELAI_MS = Number(process.env.TRADUCTION_DELAI_MS ?? 60_000);
const CORPS_MAX = 1024 * 1024;
const FILE_MAX = 20;

let moteur = null;
let repos;
let file = Promise.resolve();
let attente = 0;

function arreter() {
  moteur?.processus.kill("SIGKILL");
  moteur = null;
}

/** Le prochain message du moteur ; s'il meurt ou tarde, il est remplacé à la demande suivante. */
function reponse(processus) {
  return new Promise((ok, ko) => {
    const finir = (suite) => {
      clearTimeout(minuterie);
      processus.off("message", recu);
      processus.off("exit", mort);
      suite();
    };
    const recu = (message) => finir(() => ok(message));
    const mort = () => finir(() => ko(new Error("arret")));
    const minuterie = setTimeout(() => finir(() => ko(new Error("delai"))), DELAI_MS);
    processus.on("message", recu);
    processus.on("exit", mort);
  });
}

async function demander(sens, textes) {
  clearTimeout(repos);
  try {
    if (moteur?.sens !== sens || moteur.processus.exitCode !== null || !moteur.processus.connected) {
      arreter();
      const processus = fork(MOTEUR, [sens], { stdio: ["ignore", "ignore", "ignore", "ipc"], serialization: "advanced" });
      processus.on("error", () => {});
      moteur = { sens, processus };
      await reponse(processus);
    }
    const recue = reponse(moteur.processus);
    moteur.processus.send(textes, () => {});
    return await recue;
  } catch (erreur) {
    arreter();
    throw erreur;
  } finally {
    repos = setTimeout(arreter, REPOS_MS);
    repos.unref();
  }
}

/** Une demande à la fois ; un moteur qui s'arrête a droit à un second essai, pas un moteur trop lent. */
function traduire(sens, textes) {
  const tour = file.then(() => demander(sens, textes).catch((e) => (e.message === "arret" ? demander(sens, textes) : Promise.reject(e))));
  file = tour.catch(() => {});
  return tour;
}

function valide(d) {
  return (
    d !== null &&
    typeof d === "object" &&
    Object.hasOwn(SENS, `${d.de}-${d.vers}`) &&
    Array.isArray(d.textes) &&
    d.textes.length >= 1 &&
    d.textes.length <= 400 &&
    d.textes.every((t) => typeof t === "string" && t.length > 0 && t.length <= 8_000)
  );
}

const serveur = createServer(async (demande, retour) => {
  const repondre = (statut, corps) => {
    retour.writeHead(statut, { "content-type": "application/json", "cache-control": "no-store" });
    retour.end(JSON.stringify(corps));
  };
  if (demande.method === "GET" && demande.url === "/sante") return repondre(200, { ok: true, sens: Object.keys(SENS) });
  if (demande.method !== "POST" || demande.url !== "/traduire") return repondre(404, { erreur: "inconnu" });
  try {
    const morceaux = [];
    let taille = 0;
    for await (const morceau of demande) {
      taille += morceau.length;
      if (taille > CORPS_MAX) {
        repondre(413, { erreur: "trop-long" });
        return demande.destroy();
      }
      morceaux.push(morceau);
    }
    let d;
    try {
      d = JSON.parse(Buffer.concat(morceaux).toString("utf8"));
    } catch {
      d = null;
    }
    if (!valide(d)) return repondre(400, { erreur: "demande" });
    if (attente >= FILE_MAX) return repondre(503, { erreur: "occupe" });
    attente++;
    try {
      repondre(200, { textes: await traduire(`${d.de}-${d.vers}`, d.textes) });
    } finally {
      attente--;
    }
  } catch {
    if (!retour.headersSent) repondre(500, { erreur: "moteur" });
  }
});
serveur.listen(Number(process.env.PORT ?? 8080), process.env.HOTE ?? "0.0.0.0", () =>
  console.log(`Traducteur prêt (${serveur.address().port}).`),
);
for (const signal of ["SIGTERM", "SIGINT"])
  process.on(signal, () => {
    arreter();
    process.exit(0);
  });
