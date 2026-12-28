import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";
import { CIRCLES, circleOfType } from "../crm/network-proximity";
import type { SenderWeight } from "./important-rules";

/**
 * Le poids d'un expéditeur connu (V7 M5, étape 11B) : en favori, très proche, ou un rôle déclaré dans LE projet du mail.
 * Une simple fiche ne pèse rien, et une adresse partagée par deux fiches ne désigne personne.
 */
export async function senderWeights(
  db: Queryable,
  mails: { id: string; address: string | null; contextId: string | null }[],
): Promise<Map<string, SenderWeight>> {
  const out = new Map<string, SenderWeight>();
  const addresses = [...new Set(mails.flatMap((m) => (m.address ? [m.address.toLowerCase()] : [])))];
  if (!addresses.length) return out;
  const rows = (
    await db.query<{
      email: string;
      person: string;
      favorite: boolean;
      roles: { type: string; family: string; label: string; context: string | null; project: string | null }[];
    }>(
      `SELECT e.email, p.item_id AS person, p.favorite_at IS NOT NULL AS favorite,
              coalesce((SELECT jsonb_agg(jsonb_build_object('type', t.id, 'family', t.family, 'label', t.label, 'context', r.context_id, 'project', x.label)
                                ORDER BY t.position)
                          FROM crm_person_roles r JOIN crm_relation_types t ON t.id = r.type_id LEFT JOIN contexts x ON x.id = r.context_id
                         WHERE r.person_item_id = p.item_id AND r.validation = 'validated' AND (r.ended_on IS NULL OR r.ended_on > $2::date)), '[]') AS roles
         FROM crm_emails e JOIN crm_people p ON p.item_id = e.person_item_id JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL
        WHERE e.email = ANY($1) AND p.merged_into IS NULL`,
      // Un rôle se termine un jour de Bruxelles, pas un jour de l'horloge de la base.
      [addresses, localDate()],
    )
  ).rows;
  const close = (type: string, family: string) => CIRCLES.find((c) => c.key === circleOfType(type, family))?.close ?? false;
  for (const m of mails) {
    const people = rows.filter((r) => r.email === m.address?.toLowerCase());
    if (people.length !== 1) continue;
    const p = people[0]!;
    const inProject = p.roles.find((r) => r.context && r.context === m.contextId);
    const near = p.roles.find((r) => !r.context && close(r.type, r.family));
    const label = inProject ? `${inProject.label} · ${inProject.project}` : near ? near.label : p.favorite ? "contact favori" : null;
    if (label) out.set(m.id, { personId: p.person, label });
  }
  return out;
}
