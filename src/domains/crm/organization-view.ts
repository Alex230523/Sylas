import { z } from "zod";
import type { Queryable } from "../../lib/db";
export { ORGANIZATION_RELATION_LABELS } from "./catalog";

/**
 * Ce que montre la page d'une organisation (Communication V7, étape 04, C7) : ses liens avec les projets et
 * avec d'autres organisations. Lecture seule ; les écritures passent par les actions de l'étape 02.
 */
export type OrganizationProjectLink = {
  id: string;
  contextId: string;
  contextLabel: string;
  contextColor: string | null;
  relation: string;
  label: string | null;
  contact: { id: string; name: string } | null;
  startedOn: string | null;
  endedOn: string | null;
};

export async function organizationProjects(db: Queryable, organizationId: string): Promise<OrganizationProjectLink[]> {
  if (!z.uuid().safeParse(organizationId).success) return [];
  const rows = await db.query<{
    id: string;
    context_id: string;
    label_ctx: string;
    color: string | null;
    relation: string;
    label: string | null;
    contact_id: string | null;
    contact_name: string | null;
    started_on: string | null;
    ended_on: string | null;
  }>(
    `SELECT op.id, op.context_id, c.label AS label_ctx, c.color, op.relation, op.label, op.contact_person_id AS contact_id,
            ci.title AS contact_name, op.started_on::text, op.ended_on::text
       FROM crm_organization_projects op
       JOIN contexts c ON c.id = op.context_id
       LEFT JOIN items ci ON ci.id = op.contact_person_id AND ci.archived_at IS NULL
      WHERE op.organization_item_id = $1 AND op.validation = 'validated'
      ORDER BY op.ended_on IS NOT NULL, c.position, c.label`,
    [organizationId],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    contextId: r.context_id,
    contextLabel: r.label_ctx,
    contextColor: r.color,
    relation: r.relation,
    label: r.label,
    contact: r.contact_id && r.contact_name ? { id: r.contact_id, name: r.contact_name } : null,
    startedOn: r.started_on,
    endedOn: r.ended_on,
  }));
}

export type OrganizationLinkView = {
  id: string;
  other: { id: string; name: string };
  /** Lu depuis cette organisation : « maison mère de », « filiale de », « partenaire ». */
  role: string;
  evidence: string | null;
  startedOn: string | null;
  endedOn: string | null;
};

const ROLES: Record<string, [string, string]> = {
  "maison-mere": ["Maison mère de", "Filiale de"],
  partenariat: ["Partenaire", "Partenaire"],
  membre: ["A pour membre", "Membre de"],
  autre: ["Lié à", "Lié à"],
};

export async function organizationLinks(db: Queryable, organizationId: string): Promise<OrganizationLinkView[]> {
  if (!z.uuid().safeParse(organizationId).success) return [];
  const rows = await db.query<{
    id: string;
    outgoing: boolean;
    other_id: string;
    other_name: string;
    kind: string;
    evidence: string | null;
    started_on: string | null;
    ended_on: string | null;
  }>(
    `SELECT l.id, l.from_organization_id = $1 AS outgoing,
            CASE WHEN l.from_organization_id = $1 THEN l.to_organization_id ELSE l.from_organization_id END AS other_id,
            i.title AS other_name, l.kind, l.evidence, l.started_on::text, l.ended_on::text
       FROM crm_organization_links l
       JOIN items i ON i.id = CASE WHEN l.from_organization_id = $1 THEN l.to_organization_id ELSE l.from_organization_id END
      WHERE (l.from_organization_id = $1 OR l.to_organization_id = $1) AND i.archived_at IS NULL
      ORDER BY i.title`,
    [organizationId],
  );
  return rows.rows.map((r) => ({
    id: r.id,
    other: { id: r.other_id, name: r.other_name },
    role: (ROLES[r.kind] ?? ROLES.autre!)[r.outgoing ? 0 : 1],
    evidence: r.evidence,
    startedOn: r.started_on,
    endedOn: r.ended_on,
  }));
}
