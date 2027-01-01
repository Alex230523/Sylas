import { z } from "zod";
import type { Queryable } from "../../lib/db";
import { localDate } from "../../lib/time";
import { personEncounters } from "./encounters";
import { nextBirthday } from "./format";
import { giftIdeaLines, listGifts } from "./gifts";
import { getPerson } from "./people";
import { personCard } from "./person-card";

/**
 * Le panneau de la personne à côté d'une conversation (31/12/2026, maquette « À valider · Messages »,
 * nouveauté 2) : qui elle est pour Alex, son prochain anniversaire, la dernière rencontre, par où ils se
 * parlent, et une idée de cadeau. Lecture seule, pour Alex seul.
 *
 * La fiche compacte (`person-card.ts`), ouverte aussi depuis un mail, ne montre pas les cadeaux ; ce panneau,
 * lui, n'existe que dans Messages, sur une conversation à deux reliée à une fiche.
 */
export const panelInput = z.strictObject({ personId: z.uuid() });

export type PersonPanel = {
  id: string;
  displayName: string;
  /** « Sœur · Secrétaire de la fédération » : les liens, puis la fonction. */
  subtitle: string | null;
  /** Les projets et contextes où la personne a un rôle. */
  tags: string[];
  birthday: { date: string; inDays: number; age: number | null } | null;
  lastEncounter: { on: string; label: string | null } | null;
  channels: string[];
  giftIdea: string | null;
};

const CHANNEL_LABELS: Record<string, string> = {
  whatsapp: "WhatsApp",
  imessage: "iMessage",
  messenger: "Messenger",
  instagram: "Instagram",
  linkedin: "LinkedIn",
  slack: "Slack",
  telegram: "Telegram",
  signal: "Signal",
};

export async function personPanel(db: Queryable, input: z.input<typeof panelInput>, now = new Date()): Promise<PersonPanel | null> {
  const { personId } = panelInput.parse(input);
  const person = await getPerson(db, personId);
  if (!person) return null;
  const [card, encounters, gifts] = await Promise.all([
    personCard(db, { personId }, now),
    personEncounters(db, personId, 1),
    listGifts(db, { personId, status: ["idea"], limit: 1 }),
  ]);
  const found = card.status === "found" ? card.card : null;
  const relations = [...new Set((found?.relations ?? []).map((r) => r.label))].slice(0, 2);
  const job = [person.jobTitle, person.organization].filter(Boolean).join(", ");
  const subtitle = [...relations, job].filter(Boolean).join(" · ") || null;
  const channels = [
    ...new Set((found?.platforms ?? []).map((p) => CHANNEL_LABELS[p.platform.toLowerCase()] ?? p.platform)),
    ...(person.phones.length ? ["téléphone"] : []),
    ...(person.emails.length ? ["mail"] : []),
  ];
  const last = encounters[0];
  return {
    id: person.id,
    displayName: person.displayName,
    subtitle,
    tags: [...new Set((found?.projects ?? []).map((p) => p.label))].slice(0, 4),
    birthday: person.birthday ? nextBirthday(person.birthday, localDate(now)) : null,
    lastEncounter: last ? { on: localDate(last.occurredAt), label: last.eventTitle ?? last.reason ?? last.place } : null,
    channels: channels.slice(0, 5),
    // Un cadeau noté « idée » d'abord ; sinon la première ligne des idées écrites sur la fiche.
    giftIdea: gifts[0]?.title ?? giftIdeaLines(person.giftIdeas)[0] ?? null,
  };
}
