import { z } from "zod";
import type { Queryable } from "../../lib/db";
import { listLinks } from "../../lib/items/links";
import { localDate } from "../../lib/time";
import { getTask, isClosed } from "../tasks/tasks";
import { PLATFORMS } from "./catalog";
import { searchDirectory, type DirectoryProject } from "./directory";
import { listIdentities, listPersonRoles, resolveCorrespondent } from "./identities";
import { listInteractions } from "./interactions";

/**
 * La fiche compacte d'une personne (Communication V7, étape 04B, M8) : ouverte depuis un mail ou une
 * conversation, elle dit qui est la personne sans quitter l'écran. On la trouve par un identifiant lié, une
 * adresse exacte, un numéro normalisé ou une identité de plateforme — jamais par le nom seul.
 * Lecture seule ; aucune donnée privée (notes, cadeaux, IBAN) n'y figure.
 */
export const cardInput = z
  .strictObject({
    personId: z.uuid().optional(),
    email: z.string().trim().max(320).optional(),
    phone: z.string().trim().max(60).optional(),
    platform: z.enum(PLATFORMS).optional(),
    value: z.string().trim().max(500).optional(),
  })
  .refine((v) => v.personId || v.email || v.phone || (v.platform && v.value), "rien pour reconnaître la personne");

export type PersonCard = {
  id: string;
  displayName: string;
  photo: string | null;
  jobTitle: string | null;
  organization: string | null;
  projects: DirectoryProject[];
  relations: { label: string; contextId: string | null }[];
  emails: { label: string | null; value: string }[];
  phones: { label: string | null; value: string }[];
  platforms: { platform: string; value: string }[];
  lastExchangeAt: Date | null;
  nextMeetingAt: Date | null;
  exchanges: { id: string; kind: string; occurredAt: Date; title: string | null; href: string | null }[];
  tasks: { id: string; title: string; dueOn: string | null }[];
  files: { id: string; title: string }[];
};

export type CardResult =
  | { status: "found"; card: PersonCard }
  | { status: "ambiguous"; candidates: { personId: string; label: string }[] }
  | { status: "unknown" };

function sourceHref(kind: string, id: string): string {
  if (kind === "mail") return `/mails/${id}`;
  if (kind === "event") return `/agenda/evenements/${id}`;
  return `/elements/${id}`;
}

export async function personCard(db: Queryable, input: z.input<typeof cardInput>, now = new Date()): Promise<CardResult> {
  const data = cardInput.parse(input);
  let personId = data.personId ?? null;
  if (!personId) {
    const resolution = await resolveCorrespondent(db, { email: data.email, phone: data.phone, platform: data.platform, value: data.value });
    if (resolution.status === "ambiguous")
      return { status: "ambiguous", candidates: resolution.candidates.map(({ personId: id, label }) => ({ personId: id, label })) };
    if (resolution.status === "none") return { status: "unknown" };
    personId = resolution.personId;
  }
  const entry = (await searchDirectory(db, { ids: [personId], limit: 1 }, now)).people[0];
  if (!entry) return { status: "unknown" };
  const today = localDate(now);
  const [identities, roles, interactions, links] = await Promise.all([
    listIdentities(db, personId),
    listPersonRoles(db, personId),
    listInteractions(db, personId, 12),
    listLinks(db, personId),
  ]);
  const taskLinks = links.filter((l) => l.item.kind === "task" && !l.item.archived).slice(0, 20);
  const tasks = (await Promise.all(taskLinks.map((l) => getTask(db, l.item.id, today))))
    .filter((t): t is NonNullable<typeof t> => Boolean(t) && !isClosed(t!.status))
    .slice(0, 5)
    .map((t) => ({ id: t.id, title: t.title, dueOn: t.dueOn }));
  return {
    status: "found",
    card: {
      id: entry.id,
      displayName: entry.displayName,
      photo: entry.photo,
      jobTitle: entry.jobTitle,
      organization: entry.organization,
      projects: entry.projects,
      relations: roles.filter((r) => r.validation === "validated" && !r.endedOn).map((r) => ({ label: r.label, contextId: r.contextId })),
      emails: entry.emails,
      phones: entry.phones,
      platforms: identities.map((i) => ({ platform: i.platform, value: i.value })),
      lastExchangeAt: entry.lastExchangeAt,
      nextMeetingAt: entry.nextMeetingAt,
      exchanges: interactions
        .filter((x) => x.occurredAt <= now)
        .slice(0, 3)
        .map((x) => ({
          id: x.id,
          kind: x.kind,
          occurredAt: x.occurredAt,
          title: x.source?.title ?? x.note,
          href: x.source ? sourceHref(x.source.kind, x.source.id) : null,
        })),
      tasks,
      files: links
        .filter((l) => l.item.kind === "document" && !l.item.archived)
        .slice(0, 3)
        .map((l) => ({ id: l.item.id, title: l.item.title })),
    },
  };
}
