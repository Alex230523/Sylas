import type { Queryable } from "../../lib/db";

/**
 * Les cercles du carnet (partenaire, famille, ami) et les casquettes qu'ils
 * désignent (Couple, Famille, Amis). Partagé par la règle « casquettes-perso »
 * (src/automations/event-contexts.ts), qui range seule quand c'est sûr, et par
 * la fiche d'un rendez-vous, qui SUGGÈRE avec son motif quand ce ne l'est pas
 * (plan unique, étape 03).
 *
 * Ordre de priorité d'une casquette de rendez-vous : le choix d'Alex, puis le
 * calendrier qui a sa casquette (« Teuf » → Amis), puis le cercle des invités
 * connus. La règle n'examine donc que les rendez-vous restés dans « Perso ».
 */
export const CIRCLE_CONTEXTS = { partenaire: "couple", famille: "famille", ami: "amis" } as const;
export type Circle = keyof typeof CIRCLE_CONTEXTS;

export type CirclePerson = { circle: Circle; names: string[]; emails: string[] };

function normalize(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

const asWords = (text: string) =>
  normalize(text)
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

/** Qui, parmi les personnes des cercles, est invité ou nommé dans le titre ; par cercle. */
export function circleMatches(
  title: string,
  invited: readonly string[],
  people: readonly CirclePerson[],
): { via: "invite" | "name"; byCircle: Map<Circle, string[]> } | null {
  const emails = new Set(invited.map((e) => e.toLowerCase()));
  const group = (matched: CirclePerson[]) => {
    const byCircle = new Map<Circle, string[]>();
    for (const p of matched) byCircle.set(p.circle, [...(byCircle.get(p.circle) ?? []), p.names[0] ?? ""]);
    return byCircle;
  };
  const byInvite = people.filter((p) => p.emails.some((e) => emails.has(e.toLowerCase())));
  if (byInvite.length) return { via: "invite", byCircle: group(byInvite) };
  const words = ` ${asWords(title)} `;
  const byName = people.filter((p) => p.names.some((n) => n.length >= 3 && words.includes(` ${asWords(n)} `)));
  return byName.length ? { via: "name", byCircle: group(byName) } : null;
}

/** La sous-casquette d'un rendez-vous, ou null si le carnet ne tranche pas (rangement automatique). */
export function contextFromPeople(
  title: string,
  invited: readonly string[],
  people: readonly CirclePerson[],
): { contextId: string; via: "invite" | "name" } | null {
  const found = circleMatches(title, invited, people);
  if (!found || found.byCircle.size !== 1) return null;
  return { contextId: CIRCLE_CONTEXTS[[...found.byCircle.keys()][0]!], via: found.via };
}

export type CircleSuggestion = { contextId: string; reason: string };

const CIRCLE_WORDS: Record<Circle, string> = { partenaire: "partenaire", famille: "famille", ami: "ami" };

/**
 * Ce que la fiche d'un rendez-vous propose quand le rangement automatique
 * s'abstient : une suggestion par cercle, avec son motif (« Lucie (famille)
 * est invitée »). Vide si personne du carnet n'est concerné.
 */
export function circleSuggestions(title: string, invited: readonly string[], people: readonly CirclePerson[]): CircleSuggestion[] {
  const found = circleMatches(title, invited, people);
  if (!found) return [];
  // Toujours dans le même ordre (partenaire, famille, ami), quel que soit l'ordre du carnet.
  const order = Object.keys(CIRCLE_CONTEXTS) as Circle[];
  const circles = [...found.byCircle.entries()].sort(([a], [b]) => order.indexOf(a) - order.indexOf(b));
  return circles.map(([circle, names]) => {
    const who = [...new Set(names)].join(", ");
    const verb = found.via === "invite" ? (names.length > 1 ? "sont invités" : "est invité·e") : "est nommé·e dans le titre";
    return { contextId: CIRCLE_CONTEXTS[circle], reason: `${who} (${CIRCLE_WORDS[circle]}) ${verb}` };
  });
}

/**
 * Les personnes des cercles, d'après le carnet. `strict` (rangement
 * automatique) écarte qui est dans deux cercles : cela ne dit rien de sûr ;
 * sans lui (suggestions), la personne compte dans chacun de ses cercles.
 */
export async function loadCirclePeople(
  db: Queryable,
  options: { strict: boolean; available?: ReadonlySet<string> },
): Promise<CirclePerson[]> {
  const rows = (
    await db.query<{ given_name: string | null; title: string; tags: string[]; emails: string[] }>(
      `SELECT p.given_name, i.title, p.tags,
              coalesce(array_agg(e.email) FILTER (WHERE e.email IS NOT NULL), '{}') AS emails
         FROM crm_people p
         JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL
         LEFT JOIN crm_emails e ON e.person_item_id = p.item_id
        WHERE p.tags && ARRAY['partenaire', 'famille', 'ami']
        GROUP BY p.item_id, p.given_name, i.title, p.tags`,
    )
  ).rows;
  return rows.flatMap((r): CirclePerson[] => {
    const circles = (Object.keys(CIRCLE_CONTEXTS) as Circle[]).filter(
      (c) => r.tags.includes(c) && (!options.available || options.available.has(CIRCLE_CONTEXTS[c])),
    );
    if (options.strict && circles.length !== 1) return [];
    return circles.map((circle) => ({ circle, names: [r.title, r.given_name ?? ""].filter(Boolean), emails: r.emails }));
  });
}
