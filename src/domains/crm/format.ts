import { addDays, daysBetween } from "../../lib/time";
import type { Birthday } from "./vcard";

/**
 * Règles pures du CRM, partagées par le cœur et l'interface (fichier sans base).
 */

/** Nom réduit pour reconnaître une organisation : « Tigerstorm  ASBL » = « tigerstorm asbl » = « Tigerstórm ASBL ». */
export function matchName(name: string): string {
  return name.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/\s+/g, " ").trim().slice(0, 200);
}

/** Ligne « fonction · organisation » montrée sous un nom (et cherchée par ⌘K). */
export function personSummary(jobTitle: string | null, organization: string | null): string | null {
  return [jobTitle, organization].filter(Boolean).join(" · ") || null;
}

export function personDisplayName(fields: {
  givenName?: string | null;
  familyName?: string | null;
  organization?: string | null;
  emails?: { value: string }[];
}): string {
  return (
    [fields.givenName, fields.familyName]
      .map((v) => v?.trim())
      .filter(Boolean)
      .join(" ") ||
    fields.organization?.trim() ||
    fields.emails?.[0]?.value ||
    "Sans nom"
  );
}

const isLeap = (year: number) => (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;

/**
 * Prochain anniversaire à partir d'aujourd'hui (AAAA-MM-JJ, heure de
 * Bruxelles) : date, nombre de jours, âge atteint si l'année est connue.
 * Un 29 février se fête le 28 les années non bissextiles.
 */
export function nextBirthday(birthday: Birthday, today: string): { date: string; inDays: number; age: number | null } {
  const year = Number(today.slice(0, 4));
  const dateIn = (y: number) => {
    const day = birthday.month === 2 && birthday.day === 29 && !isLeap(y) ? 28 : birthday.day;
    return `${y}-${String(birthday.month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };
  let date = dateIn(year);
  if (date < today) date = dateIn(year + 1);
  const age = birthday.year === null ? null : Number(date.slice(0, 4)) - birthday.year;
  return { date, inDays: daysBetween(today, date), age: age !== null && age >= 0 ? age : null };
}

/** « 17 mai » ou « 17 mai 1990 ». */
export function formatBirthday(birthday: Birthday): string {
  const month = new Intl.DateTimeFormat("fr-BE", { month: "long", timeZone: "UTC" }).format(
    new Date(Date.UTC(2000, birthday.month - 1, 1)),
  );
  return `${birthday.day} ${month}${birthday.year ? ` ${birthday.year}` : ""}`;
}

/** Date à partir de laquelle une personne « à suivre » est en retard de nouvelles (AAAA-MM-JJ), ou null. */
export function contactDueOn(lastInteractionDay: string | null, keepInTouchDays: number | null, createdDay: string): string | null {
  if (!keepInTouchDays) return null;
  return addDays(lastInteractionDay ?? createdDay, keepInTouchDays);
}

export const RELATIONSHIP_KINDS = {
  famille: "Famille",
  partenaire: "Partenaire",
  ami: "Ami·e",
  collegue: "Collègue",
  client: "Client",
  autre: "Autre",
} as const;
export type RelationshipKind = keyof typeof RELATIONSHIP_KINDS;
export const RELATIONSHIP_KIND_IDS = Object.keys(RELATIONSHIP_KINDS) as [RelationshipKind, ...RelationshipKind[]];

export const INTERACTION_KINDS = {
  mail_received: "Mail reçu",
  mail_sent: "Mail envoyé",
  meeting: "Rendez-vous",
  call: "Appel",
  message: "Message",
  note: "Note",
} as const;
export type InteractionKind = keyof typeof INTERACTION_KINDS;
/** Ce qu'Alex peut noter à la main (les mails viennent de la boîte). */
export const MANUAL_INTERACTION_KINDS = ["meeting", "call", "message", "note"] as const;

/** Libellés proposés pour les adresses et les numéros (un libellé libre reste possible). */
export const EMAIL_LABEL_SUGGESTIONS = ["perso", "travail", "autre"] as const;
export const PHONE_LABEL_SUGGESTIONS = ["mobile", "iPhone", "domicile", "travail", "principal", "autre"] as const;
