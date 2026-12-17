import { z } from "zod";
import { AppError } from "../../lib/errors";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { emitEvent } from "../../lib/events/events";
import { parseCsv } from "../sport/strava-archive";

/**
 * Lien LinkedIn des personnes du CRM (lot 20). Alex n'en veut que le lien,
 * et seulement pour les personnes déjà dans ses contacts : SYLAS ne crée
 * jamais une fiche depuis LinkedIn, et ne garde ni messages, ni entreprise,
 * ni poste tirés de LinkedIn. Le lien est propre au CRM (pas envoyé à iCloud).
 */

/** « linkedin.com/in/lea-temoin/?trk=… » → « https://www.linkedin.com/in/lea-temoin » ; null si ce n'est pas un profil. */
export function normalizeLinkedinUrl(value: string): string | null {
  const raw = value.trim();
  if (!raw) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  if (!/^([a-z]{2,3}\.)?linkedin\.com$/i.test(url.hostname)) return null;
  const match = /^\/in\/([A-Za-z0-9%_-]{2,100})\/?$/.exec(url.pathname);
  return match ? `https://www.linkedin.com/in/${match[1]}` : null;
}

export const linkedinUrlSchema = z
  .string()
  .max(300)
  .transform((v, ctx) => {
    if (!v.trim()) return null;
    const url = normalizeLinkedinUrl(v);
    if (!url) ctx.addIssue({ code: "custom", message: "colle l'adresse d'un profil LinkedIn (linkedin.com/in/…)" });
    return url;
  })
  .nullable();

export async function setPersonLinkedin(
  db: Queryable,
  personId: string,
  value: string | null,
  actor: Actor,
): Promise<{ url: string | null }> {
  const url = linkedinUrlSchema.parse(value);
  return withTransaction(db, async (client) => {
    const updated = await client.query(
      `UPDATE crm_people p SET linkedin_url = $2 FROM items i
        WHERE p.item_id = $1 AND i.id = p.item_id AND i.archived_at IS NULL AND p.linkedin_url IS DISTINCT FROM $2`,
      [personId, url],
    );
    if (!updated.rowCount) {
      const exists = await client.query(
        `SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id WHERE p.item_id = $1 AND i.archived_at IS NULL`,
        [personId],
      );
      if (!exists.rowCount) throw new AppError("NOT_FOUND", "personne introuvable");
      return { url };
    }
    await client.query(`UPDATE items SET updated_at = now() WHERE id = $1`, [personId]);
    await emitEvent(client, { type: "item.updated", actor, itemId: personId, payload: { fields: ["linkedin"] } });
    return { url };
  });
}

/** Nom sans accents, casse ni ponctuation, pour rapprocher « Léa Témoin » de « lea temoin ». */
export function nameKey(given: string | null | undefined, family: string | null | undefined): string {
  return `${given ?? ""} ${family ?? ""}`
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export type LinkedinConnection = { name: string; url: string; email: string | null };

/**
 * L'export « Connections.csv » de LinkedIn (Données et confidentialité ›
 * Obtenir une copie de vos données) : quelques lignes de notes, puis
 * « First Name,Last Name,URL,Email Address,Company,Position,Connected On ».
 * On n'en lit que le nom, le lien et l'adresse (souvent vide).
 */
export function parseLinkedinConnections(text: string): LinkedinConnection[] {
  const rows = parseCsv(text);
  const headerIndex = rows.findIndex((r) => r.some((c) => c.trim() === "First Name") && r.some((c) => c.trim() === "URL"));
  if (headerIndex < 0)
    throw new AppError("INVALID_INPUT", "ce n'est pas l'export « Connections » de LinkedIn (colonnes First Name, Last Name, URL)");
  const header = rows[headerIndex]!.map((c) => c.trim());
  const col = (name: string) => header.indexOf(name);
  const [first, last, link, mail] = [col("First Name"), col("Last Name"), col("URL"), col("Email Address")];
  const out: LinkedinConnection[] = [];
  for (const row of rows.slice(headerIndex + 1)) {
    const url = normalizeLinkedinUrl(row[link] ?? "");
    const name = nameKey(row[first], row[last]);
    if (!url || !name) continue;
    const email = (row[mail] ?? "").trim().toLowerCase();
    out.push({ name, url, email: email.includes("@") ? email : null });
  }
  return out;
}

export type LinkedinImportReport = { connections: number; linked: number; alreadyLinked: number; notInContacts: number; ambiguous: number };

/**
 * Relie les contacts existants à leur profil : par adresse mail d'abord, puis
 * par nom quand une seule personne le porte. Un lien déjà saisi n'est jamais
 * remplacé ; une personne absente du CRM est simplement comptée.
 */
export async function importLinkedinConnections(db: Queryable, csv: string, actor: Actor): Promise<LinkedinImportReport> {
  const connections = parseLinkedinConnections(csv);
  return withTransaction(db, async (client) => {
    const people = (
      await client.query<{ item_id: string; given_name: string | null; family_name: string | null; linkedin_url: string | null }>(
        `SELECT p.item_id, p.given_name, p.family_name, p.linkedin_url
           FROM crm_people p JOIN items i ON i.id = p.item_id WHERE i.archived_at IS NULL`,
      )
    ).rows;
    const byName = new Map<string, typeof people>();
    for (const p of people) {
      const key = nameKey(p.given_name, p.family_name);
      if (key) byName.set(key, [...(byName.get(key) ?? []), p]);
    }
    const emails = new Map(
      (await client.query<{ email: string; person_item_id: string }>(`SELECT email, person_item_id FROM crm_emails`)).rows.map((r) => [
        r.email,
        r.person_item_id,
      ]),
    );
    const report: LinkedinImportReport = { connections: connections.length, linked: 0, alreadyLinked: 0, notInContacts: 0, ambiguous: 0 };
    const seen = new Set<string>();
    for (const c of connections) {
      const byMail = c.email ? people.find((p) => p.item_id === emails.get(c.email!)) : undefined;
      const candidates = byMail ? [byMail] : (byName.get(c.name) ?? []);
      if (candidates.length === 0) {
        report.notInContacts++;
        continue;
      }
      if (candidates.length > 1) {
        report.ambiguous++;
        continue;
      }
      const person = candidates[0]!;
      if (person.linkedin_url || seen.has(person.item_id)) {
        report.alreadyLinked++;
        continue;
      }
      seen.add(person.item_id);
      await client.query(`UPDATE crm_people SET linkedin_url = $2 WHERE item_id = $1 AND linkedin_url IS NULL`, [person.item_id, c.url]);
      report.linked++;
    }
    await emitEvent(client, { type: "crm.linkedin_imported", actor, payload: report });
    return report;
  });
}
