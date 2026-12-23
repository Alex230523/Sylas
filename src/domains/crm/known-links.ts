import type { Queryable } from "../../lib/db";

/**
 * Les liens connus entre personnes (et mentions), validés seulement : une suggestion attend, un lien écarté ou
 * une fiche archivée n'apparaît nulle part, y compris dans les compteurs. Un seul enregistrement, lu dans les deux
 * sens. Lecture commune de « Mon réseau », de « Qui connaît qui » et de l'arbre généalogique (Communication V7).
 */
export type KnownLink = {
  id: string;
  a: string;
  b: string;
  aLabel: string;
  bLabel: string;
  aKind: "person" | "mention";
  bKind: "person" | "mention";
  /** Type orienté (« a est parent de b ») ; null pour une ancienne relation non orientée. */
  typeId: string | null;
  startedOn: string | null;
  endedOn: string | null;
  text: string;
  detail: string;
};

const SOURCE_LABEL: Record<string, string> = {
  legacy: "relation notée",
  manual: "saisie par toi",
  icloud: "iCloud",
  mail: "un mail",
  message: "un message",
  calendar: "l'agenda",
  import: "un import",
  suggestion: "suggestion validée",
};

export function periodText(startedOn: string | null, endedOn: string | null): string | null {
  if (startedOn && endedOn) return `du ${startedOn} au ${endedOn}`;
  if (startedOn) return `depuis ${startedOn}`;
  if (endedOn) return `jusqu'au ${endedOn}`;
  return null;
}

export async function knownLinks(db: Queryable, projects: ReadonlyMap<string, { label: string }>): Promise<KnownLink[]> {
  const rows = await db.query<{
    id: string;
    a: string;
    b: string;
    a_label: string;
    b_label: string;
    a_mention: boolean;
    b_mention: boolean;
    type_id: string | null;
    label: string;
    reverse_label: string | null;
    symmetric: boolean;
    context_id: string | null;
    started_on: string | null;
    ended_on: string | null;
    source: string;
  }>(
    `SELECT l.id, coalesce(l.from_person_id, l.from_mention_id) AS a, coalesce(l.to_person_id, l.to_mention_id) AS b,
            coalesce(fi.title, fm.label) AS a_label, coalesce(ti.title, tm.label) AS b_label,
            fm.id IS NOT NULL AS a_mention, tm.id IS NOT NULL AS b_mention, l.type_id,
            t.label, r.label AS reverse_label, t.is_symmetric AS symmetric, l.context_id, l.started_on::text, l.ended_on::text, l.source
       FROM crm_links l
       JOIN crm_relation_types t ON t.id = l.type_id
       LEFT JOIN crm_relation_types r ON r.id = t.reverse_id
       LEFT JOIN items fi ON fi.id = l.from_person_id LEFT JOIN crm_mentions fm ON fm.id = l.from_mention_id
       LEFT JOIN items ti ON ti.id = l.to_person_id LEFT JOIN crm_mentions tm ON tm.id = l.to_mention_id
      WHERE l.validation = 'validated'
        AND (fi.id IS NULL OR fi.archived_at IS NULL) AND (ti.id IS NULL OR ti.archived_at IS NULL)
     UNION ALL
     SELECT r.id, r.person_item_id, r.other_item_id, pi.title, oi.title, false, false, NULL, coalesce(r.label, r.kind), NULL, true,
            NULL, NULL, NULL, 'legacy'
       FROM crm_relationships r JOIN items pi ON pi.id = r.person_item_id JOIN items oi ON oi.id = r.other_item_id
      WHERE pi.archived_at IS NULL AND oi.archived_at IS NULL
      ORDER BY id`,
  );
  return rows.rows.map((r) => ({
    id: r.id,
    a: r.a,
    b: r.b,
    aLabel: r.a_label,
    bLabel: r.b_label,
    aKind: r.a_mention ? "mention" : "person",
    bKind: r.b_mention ? "mention" : "person",
    typeId: r.type_id,
    startedOn: r.started_on,
    endedOn: r.ended_on,
    text: r.symmetric
      ? `${r.a_label} et ${r.b_label} : ${r.label.toLowerCase()}`
      : `${r.a_label} est ${r.label.toLowerCase()} de ${r.b_label} · ${r.b_label} est ${(r.reverse_label ?? r.label).toLowerCase()} de ${r.a_label}`,
    detail: [
      r.context_id ? `Projet : ${projects.get(r.context_id)?.label ?? r.context_id}` : null,
      periodText(r.started_on, r.ended_on),
      `Source : ${SOURCE_LABEL[r.source] ?? r.source}`,
    ]
      .filter(Boolean)
      .join(" · "),
  }));
}
