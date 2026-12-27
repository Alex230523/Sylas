import type { Queryable } from "../../lib/db";
import { listLeases, listProperties } from "./properties";
import { propertyRemarks } from "./property-format";
import { openIssueCounts } from "./property-issues";
import { missingRents, ofMonth, shiftMonth } from "./property-ledger-format";
import { listMovements, listRules } from "./property-ledger";
import { regionRemarks } from "./property-region";

/**
 * Ce que les biens immobiliers font remonter sur la page Aujourd'hui (ADR 0073) :
 * les mêmes constats que sur les écrans des biens, un par ligne, avec le nom du
 * bien. Aucun montant : la ligne mène à la fiche.
 *
 * Sans bien « en cours », une seule lecture et rien d'autre : la page
 * Aujourd'hui ne paie pas pour un module vide.
 */
export type PropertyFact = { text: string; href: string; tone?: "warning" };

const DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const formatDay = (day: string) => DAY.format(new Date(`${day}T00:00:00Z`));

/** Un certificat PEB qui expire dans les `days` jours, ou déjà expiré. */
export function pebRemark(pebValidUntil: string | null, today: string, days = 90): string | null {
  if (!pebValidUntil) return null;
  if (pebValidUntil < today) return `certificat PEB expiré depuis le ${formatDay(pebValidUntil)}`;
  const limit = new Date(Date.parse(`${today}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  return pebValidUntil <= limit ? `certificat PEB valable jusqu'au ${formatDay(pebValidUntil)}` : null;
}

const lower = (text: string) => text.charAt(0).toLowerCase() + text.slice(1);

export async function propertyFacts(db: Queryable, today: string, limit = 6): Promise<PropertyFact[]> {
  const active = (await listProperties(db)).filter((p) => p.stage === "actif");
  if (!active.length) return [];
  const from = `${shiftMonth(today.slice(0, 7), -5)}-01`;
  const [leases, movements, rules, issues] = await Promise.all([
    listLeases(db),
    listMovements(db, from, today),
    listRules(db),
    openIssueCounts(db),
  ]);
  const urgent: PropertyFact[] = [];
  const calm: PropertyFact[] = [];
  for (const property of active) {
    const href = `/finances/biens/${property.id}`;
    const own = leases.filter((l) => l.propertyId === property.id);
    const add = (text: string, anchor: string, warning: boolean) =>
      (warning ? urgent : calm).push({
        text: `${property.name} : ${text}`,
        href: `${href}${anchor}`,
        ...(warning ? { tone: "warning" as const } : {}),
      });

    if (property.role === "owner") {
      const seen = movements.filter((m) => m.propertyId === property.id);
      const tracked = rules.some((r) => r.propertyId === property.id) || seen.some((m) => m.amountCents > 0);
      // Un seul rappel par bien, pour le mois le plus ancien : la fiche montre les autres.
      const unpaid = tracked ? missingRents(own, seen, today)[0] : undefined;
      if (unpaid) add(`loyer ${ofMonth(unpaid.month)} pas vu en entier`, "#reel", true);
    }
    for (const r of propertyRemarks(property, own, today)) add(lower(r.text.replace(/\.$/, "")), "#baux", r.tone === "warning");
    for (const r of regionRemarks(property, own, today)) add(lower(r.text.replace(/\.$/, "")), "#baux", r.tone === "warning");
    const open = issues.get(property.id) ?? 0;
    if (open > 0) add(`${open} problème${open > 1 ? "s" : ""} à régler`, "#problemes", false);
    const peb = pebRemark(property.pebValidUntil, today);
    if (peb) add(peb, "#fiche", property.pebValidUntil! < today);
  }
  return [...urgent, ...calm].slice(0, limit);
}
