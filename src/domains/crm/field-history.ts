import type { Queryable } from "../../lib/db";

/**
 * Le journal des champs d'une fiche (Communication V7, étape 10C, C12) : emploi, organisation et coordonnées, avant et
 * après, qu'Alex les change ou qu'iCloud les apporte. Une adresse postale n'y est JAMAIS écrite : on garde seulement
 * qu'elle a changé, et quand. Le journal général (events) ne reçoit que des noms de champs.
 */
type Entry = { label: string | null; value: string };
export type HistoryValues = {
  organization: string | null;
  jobTitle: string | null;
  emails: Entry[];
  phones: Entry[];
  addresses: unknown[];
};

const values = (list: Entry[]) => JSON.stringify(list.map((e) => e.value.trim().toLowerCase()).sort());
const text = (v: string | null) => v?.trim() || null;

export async function recordFieldHistory(
  client: Queryable,
  personId: string,
  before: HistoryValues,
  after: HistoryValues,
  source: "manual" | "icloud",
): Promise<void> {
  const rows: [string, string | null, string | null][] = [];
  if (text(before.organization) !== text(after.organization))
    rows.push(["organization", text(before.organization), text(after.organization)]);
  if (text(before.jobTitle) !== text(after.jobTitle)) rows.push(["job_title", text(before.jobTitle), text(after.jobTitle)]);
  // Un libellé ou un ordre qui change n'est pas une nouvelle coordonnée.
  for (const field of ["emails", "phones"] as const)
    if (values(before[field]) !== values(after[field])) rows.push([field, JSON.stringify(before[field]), JSON.stringify(after[field])]);
  // Une première adresse n'est pas un changement ; deux adresses différentes, si.
  if (before.addresses.length && JSON.stringify(before.addresses) !== JSON.stringify(after.addresses)) rows.push(["addresses", null, null]);
  for (const [field, old, next] of rows)
    await client.query(
      `INSERT INTO crm_field_changes (person_id, field, old_value, new_value, source, origin) VALUES ($1, $2, $3, $4, $5, $6)`,
      [personId, field, old, next, source, source === "manual" ? "confirmed" : "auto"],
    );
}
