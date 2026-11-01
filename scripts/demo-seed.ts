/**
 * npm run demo:seed — données de démonstration pour le développement et la CI.
 *
 * Crée quelques éléments FICTIFS reliés entre eux (source « demo »), pour
 * essayer la recherche ⌘K, les liens universels et le journal. Rejouable sans
 * doublon (identifiants externes). Refuse de tourner en production.
 */
import pg from "pg";
import { databaseUrl } from "../src/lib/env";
import { upsertExternalItem } from "../src/lib/items/items";
import { linkItems } from "../src/lib/items/links";
import type { ItemKind } from "../src/lib/items/kinds";
import type { Relation } from "../src/lib/items/relations";

if (process.env.NODE_ENV === "production" && !process.argv.includes("--force")) {
  console.error("demo:seed refuse de tourner en production (données fictives).");
  process.exit(1);
}

const pool = new pg.Pool({ connectionString: databaseUrl(), application_name: "sylas-demo-seed" });
const inDays = (days: number, hour: number) => {
  const date = new Date();
  date.setDate(date.getDate() + days);
  date.setHours(hour, 0, 0, 0);
  return date;
};

const items: { key: string; kind: ItemKind; title: string; summary?: string; contextId: string; occurredAt?: Date }[] = [
  {
    key: "entrainement",
    kind: "event",
    title: "Entraînement Tigerstorm",
    summary: "Salle habituelle, 10 h. Exemple de démonstration.",
    contextId: "tigerstorm",
    occurredAt: inDays(1, 10),
  },
  {
    key: "materiel",
    kind: "task",
    title: "Préparer le matériel pour l'entraînement",
    summary: "Ballons, chasubles, trousse de secours.",
    contextId: "tigerstorm",
  },
  {
    key: "subsides",
    kind: "task",
    title: "Envoyer le dossier de subsides",
    summary: "Pièces justificatives et budget prévisionnel (démo).",
    contextId: "tigerstorm",
    occurredAt: inDays(2, 9),
  },
  {
    key: "mail-licences",
    kind: "mail",
    title: "Licences 2027 à valider",
    summary: "Mail fictif : la fédération demande de valider les licences.",
    contextId: "tigerstorm",
  },
  { key: "licences", kind: "task", title: "Valider les licences 2027", contextId: "tigerstorm" },
  { key: "federation", kind: "organization", title: "Fédération (démo)", contextId: "tigerstorm" },
  { key: "volte", kind: "event", title: "Point partenaires Volte", contextId: "volte", occurredAt: inDays(1, 14) },
  {
    key: "pret",
    kind: "app_request",
    title: "Utilisateur Prêt : accès bloqué",
    summary: "Demande fictive reçue par mail.",
    contextId: "pret",
  },
  {
    key: "terrain",
    kind: "note",
    title: "Grille de critères du terrain",
    summary: "Surface, prix, isolement, accès, risques climatiques.",
    contextId: "homestead",
  },
  { key: "seance", kind: "workout", title: "Séance salle · Dos-Triceps", contextId: "perso", occurredAt: inDays(0, 18) },
  { key: "atom", kind: "goal", title: "Atom Run 8 km", summary: "Objectif 4:20/km (exemple).", contextId: "perso" },
];

const links: { from: string; to: string; relation: Relation }[] = [
  { from: "materiel", to: "entrainement", relation: "prepares" },
  { from: "licences", to: "mail-licences", relation: "created_from" },
  { from: "mail-licences", to: "federation", relation: "involves" },
  { from: "subsides", to: "federation", relation: "involves" },
  { from: "seance", to: "atom", relation: "part_of" },
];

try {
  const ids = new Map<string, string>();
  let created = 0;
  for (const item of items) {
    const { item: saved, outcome } = await upsertExternalItem(pool, { ...item, source: "demo", externalId: `demo-${item.key}` }, "system");
    ids.set(item.key, saved.id);
    if (outcome === "created") created++;
  }
  let linked = 0;
  for (const link of links) {
    const result = await linkItems(
      pool,
      { fromItemId: ids.get(link.from)!, toItemId: ids.get(link.to)!, relation: link.relation },
      "system",
    );
    if (result.created) linked++;
  }
  console.log(`Démo : ${created} élément(s) créé(s), ${linked} lien(s) ajouté(s) (déjà présents ignorés).`);
} finally {
  await pool.end();
}
