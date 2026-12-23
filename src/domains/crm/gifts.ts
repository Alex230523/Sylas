import { z } from "zod";
import type { Actor } from "../../lib/audit/audit";
import { withTransaction, type PoolClient, type Queryable } from "../../lib/db";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { localDate, startOfLocalDay } from "../../lib/time";
import { expensesNear, type ExpenseCandidate } from "../finances/match";
import { updateTask } from "../tasks/tasks";
import { nextBirthday } from "./format";
import { updatePerson } from "./people";

/**
 * Cadeaux (Communication V7, étape 10C, C12) : idée, acheté, offert ; budget prévu, cadeau collectif, contributions.
 *
 * - La dépense est celle que Finances a DÉJÀ relevée : on la relie, on n'en crée jamais. Une contribution promise ou
 *   reçue n'est pas une opération : elle ne change aucun total de Finances.
 * - Une contribution privée ne sort jamais de cette fiche : le récapitulatif à partager la tait et dit qu'il est partiel.
 * - Les idées notées en texte libre sur la fiche restent là ; en suivre une la retire du texte, sans doublon.
 */
export const GIFT_LEAD_DAYS = 21;
export const OCCASIONS = { birthday: "Anniversaire", christmas: "Noël", other: "Autre occasion" } as const;
export type Occasion = keyof typeof OCCASIONS;
export const GIFT_STATUS = { idea: "Idée", bought: "Acheté", given: "Offert" } as const;
export type GiftStatus = keyof typeof GIFT_STATUS;

export type Contribution = { id: string; name: string; amountEur: number; paid: boolean; private: boolean };
export type Gift = {
  id: string;
  personId: string;
  personName: string;
  title: string;
  occasion: Occasion;
  targetDate: string | null;
  budgetEur: number | null;
  status: GiftStatus;
  givenOn: string | null;
  shared: boolean;
  note: string | null;
  expense: { id: string; title: string; bookedOn: string; amountEur: number } | null;
  contributions: Contribution[];
};

type Row = {
  id: string;
  person_id: string;
  person_name: string;
  title: string;
  occasion: Occasion;
  target_date: string | null;
  budget_cents: number | null;
  status: GiftStatus;
  given_on: string | null;
  shared: boolean;
  note: string | null;
  expense_item_id: string | null;
  expense_title: string | null;
  booked_on: string | null;
  amount_cents: string | null;
  contributions: { id: string; name: string; amount: number; paid: boolean; private: boolean }[];
};

export async function listGifts(
  db: Queryable,
  filter: { personId?: string; id?: string; status?: GiftStatus[]; limit?: number } = {},
): Promise<Gift[]> {
  const rows = (
    await db.query<Row>(
      `SELECT g.id, g.person_id, pi.title AS person_name, g.title, g.occasion, g.target_date::text, g.budget_cents, g.status, g.given_on::text,
              g.shared, g.note, g.expense_item_id, ei.title AS expense_title, t.booked_on::text, t.amount_cents::text,
              coalesce((SELECT json_agg(json_build_object('id', c.id, 'name', c.name, 'amount', c.amount_cents, 'paid', c.paid, 'private', c.private)
                                        ORDER BY c.created_at, c.id)
                          FROM crm_gift_contributions c WHERE c.gift_id = g.id), '[]') AS contributions
         FROM crm_gifts g JOIN items pi ON pi.id = g.person_id AND pi.archived_at IS NULL
         LEFT JOIN finance_transactions t ON t.item_id = g.expense_item_id LEFT JOIN items ei ON ei.id = t.item_id
        WHERE ($1::uuid IS NULL OR g.person_id = $1) AND ($2::uuid IS NULL OR g.id = $2) AND ($3::text[] IS NULL OR g.status = ANY($3))
        ORDER BY (g.status = 'given'), CASE WHEN g.status = 'given' THEN NULL ELSE g.target_date END NULLS LAST, g.given_on DESC NULLS LAST, g.created_at DESC
        LIMIT $4`,
      [filter.personId ?? null, filter.id ?? null, filter.status ?? null, filter.limit ?? 200],
    )
  ).rows;
  return rows.map((r) => ({
    id: r.id,
    personId: r.person_id,
    personName: r.person_name,
    title: r.title,
    occasion: r.occasion,
    targetDate: r.target_date,
    budgetEur: r.budget_cents === null ? null : r.budget_cents / 100,
    status: r.status,
    givenOn: r.given_on,
    shared: r.shared,
    note: r.note,
    expense: r.booked_on
      ? { id: r.expense_item_id!, title: r.expense_title!, bookedOn: r.booked_on, amountEur: Math.abs(Number(r.amount_cents)) / 100 }
      : null,
    contributions: r.contributions.map((c) => ({ id: c.id, name: c.name, amountEur: c.amount / 100, paid: c.paid, private: c.private })),
  }));
}

/** Ce que le cadeau coûte à Alex : la dépense réelle si elle est reliée, sinon le budget prévu, moins les contributions. */
export function ownShare(
  g: Pick<Gift, "expense" | "budgetEur" | "contributions">,
): { amountEur: number; basis: "expense" | "budget" } | null {
  const total = g.expense?.amountEur ?? g.budgetEur;
  if (total === null) return null;
  const given = g.contributions.reduce((sum, c) => sum + Math.round(c.amountEur * 100), 0);
  return { amountEur: Math.max(0, Math.round(total * 100) - given) / 100, basis: g.expense ? "expense" : "budget" };
}

const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });
/** Le texte à copier pour les participants : une contribution privée n'y est pas, ni un total qui la trahirait. */
export function shareableSummary(g: Gift): string {
  const open = g.contributions.filter((c) => !c.private);
  const hidden = open.length < g.contributions.length;
  return [
    `Cadeau pour ${g.personName} : ${g.title}`,
    ...open.map((c) => `- ${c.name} : ${EUR.format(c.amountEur)}${c.paid ? " (reçu)" : ""}`),
    ...(open.length === 0 && !hidden ? ["Aucune contribution pour l'instant."] : []),
    ...(hidden ? ["Liste partielle."] : []),
  ].join("\n");
}

/** En euros à l'entrée ; converti à l'écriture seulement. Un schéma qui convertit se ferait appliquer deux fois (action, puis cœur). */
const euros = z.number().min(0).max(1_000_000);
const toCents = (v: number) => Math.round(v * 100);
const giftFields = {
  title: z.string().trim().min(1).max(200),
  occasion: z.enum(["birthday", "christmas", "other"]).default("birthday"),
  targetDate: z.iso.date().nullish(),
  budgetEur: euros.nullish(),
  shared: z.boolean().default(false),
  note: z
    .string()
    .trim()
    .max(1000)
    .nullish()
    .transform((v) => v || null),
};
export const giftInput = z.strictObject({
  personId: z.uuid(),
  id: z.uuid().nullish(),
  ...giftFields,
  /** La ligne du champ « Idées cadeaux » que ce cadeau reprend : elle quitte le texte. */
  fromIdea: z.string().max(2000).nullish(),
});
export const giftStatusInput = z.strictObject({
  id: z.uuid(),
  status: z.enum(["idea", "bought", "given"]),
  givenOn: z.iso.date().nullish(),
});
export const contributionInput = z.strictObject({
  giftId: z.uuid(),
  id: z.uuid().nullish(),
  name: z.string().trim().min(1).max(120),
  amountEur: euros.refine((v) => toCents(v) > 0, "un montant plus grand que zéro"),
  paid: z.boolean().default(false),
  private: z.boolean().default(false),
});
export const giftExpenseInput = z.strictObject({ id: z.uuid(), expenseId: z.uuid().nullable() });
export const giftLeadInput = z.strictObject({ personId: z.uuid(), days: z.number().int().min(0).max(120).nullable() });

type Change = "created" | "updated" | "removed" | "status" | "contribution" | "expense" | "lead";
const emit = (client: PoolClient, actor: Actor, action: Change) =>
  emitEvent(client, { type: "crm.gift_changed", actor, payload: { action } });

async function lockGift(client: PoolClient, id: string) {
  const gift = (
    await client.query<{ person_id: string; occasion: Occasion; target_date: string | null; status: GiftStatus }>(
      `SELECT person_id, occasion, target_date::text, status FROM crm_gifts WHERE id = $1 FOR UPDATE`,
      [id],
    )
  ).rows[0];
  if (!gift) throw new AppError("NOT_FOUND", "Ce cadeau est introuvable.");
  return gift;
}
const read = async (client: Queryable, id: string) => (await listGifts(client, { id }))[0]!;

export const giftIdeaLines = (text: string | null) =>
  (text ?? "")
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*[-•*]\s*/, "").trim())
    .filter(Boolean);

export async function saveGift(db: Queryable, input: z.input<typeof giftInput>, actor: Actor, today = localDate()): Promise<Gift> {
  const data = giftInput.parse(input);
  return withTransaction(db, async (client) => {
    const person = (
      await client.query<{ m: number | null; d: number | null; y: number | null; ideas: string | null }>(
        `SELECT p.birthday_month AS m, p.birthday_day AS d, p.birth_year AS y, p.gift_ideas AS ideas
           FROM crm_people p JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL WHERE p.item_id = $1 FOR UPDATE OF p`,
        [data.personId],
      )
    ).rows[0];
    if (!person) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    // Sans date choisie, un cadeau d'anniversaire vise le prochain : l'année de naissance n'est pas nécessaire.
    const target =
      data.targetDate ??
      (data.occasion === "birthday" && person.m && person.d
        ? nextBirthday({ month: person.m, day: person.d, year: person.y }, today).date
        : data.occasion === "christmas"
          ? `${today.slice(5) > "12-25" ? Number(today.slice(0, 4)) + 1 : today.slice(0, 4)}-12-25`
          : null);
    const values = [data.title, data.occasion, target, data.budgetEur == null ? null : toCents(data.budgetEur), data.shared, data.note];
    let id = data.id ?? null;
    if (id) {
      if ((await lockGift(client, id)).person_id !== data.personId) throw new AppError("NOT_FOUND", "Ce cadeau est introuvable.");
      await client.query(
        `UPDATE crm_gifts SET title = $2, occasion = $3, target_date = $4, budget_cents = $5, shared = $6, note = $7 WHERE id = $1`,
        [id, ...values],
      );
    } else {
      id = (
        await client.query<{ id: string }>(
          `INSERT INTO crm_gifts (person_id, title, occasion, target_date, budget_cents, shared, note) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
          [data.personId, ...values],
        )
      ).rows[0]!.id;
      if (data.fromIdea) {
        const lines = (person.ideas ?? "").split(/\r?\n/);
        const index = lines.findIndex((l) => giftIdeaLines(l)[0] === data.fromIdea);
        if (index >= 0) {
          lines.splice(index, 1);
          await updatePerson(client, data.personId, { giftIdeas: lines.join("\n") }, actor);
        }
      }
    }
    await emit(client, actor, data.id ? "updated" : "created");
    return read(client, id);
  });
}

/** Les tâches « Cadeau pour… » de la règle du matin, retrouvées par leur identifiant : une par anniversaire ou par cadeau. */
export const birthdayTaskKey = (personId: string, date: string) => `cadeau:${personId}:${date}`;
export const giftTaskKey = (giftId: string) => `cadeau:${giftId}`;

export async function setGiftStatus(
  db: Queryable,
  input: z.input<typeof giftStatusInput>,
  actor: Actor,
  today = localDate(),
): Promise<Gift> {
  const data = giftStatusInput.parse(input);
  return withTransaction(db, async (client) => {
    const gift = await lockGift(client, data.id);
    await client.query(`UPDATE crm_gifts SET status = $2, given_on = $3 WHERE id = $1`, [
      data.id,
      data.status,
      data.status === "given" ? (data.givenOn ?? today) : null,
    ]);
    if (data.status !== "idea") {
      // Le cadeau est trouvé : la tâche qui rappelait de le chercher n'a plus lieu d'être.
      const keys = [
        giftTaskKey(data.id),
        ...(gift.occasion === "birthday" && gift.target_date ? [birthdayTaskKey(gift.person_id, gift.target_date)] : []),
      ];
      const tasks = await client.query<{ id: string }>(
        `SELECT i.id FROM items i JOIN tasks t ON t.item_id = i.id
          WHERE i.source = 'automation' AND i.external_id = ANY($1::text[]) AND i.archived_at IS NULL AND t.status NOT IN ('done', 'cancelled')`,
        [keys],
      );
      for (const t of tasks.rows) await updateTask(client, t.id, { status: "done" }, actor, today);
    }
    await emit(client, actor, "status");
    return read(client, data.id);
  });
}

export async function removeGift(db: Queryable, id: string, actor: Actor): Promise<{ removed: true }> {
  return withTransaction(db, async (client) => {
    await lockGift(client, id);
    await client.query(`DELETE FROM crm_gifts WHERE id = $1`, [id]);
    await emit(client, actor, "removed");
    return { removed: true };
  });
}

export async function saveContribution(db: Queryable, input: z.input<typeof contributionInput>, actor: Actor): Promise<Gift> {
  const data = contributionInput.parse(input);
  return withTransaction(db, async (client) => {
    await lockGift(client, data.giftId);
    const values = [data.giftId, data.name, toCents(data.amountEur), data.paid, data.private];
    const done = data.id
      ? await client.query(
          `UPDATE crm_gift_contributions SET name = $2, amount_cents = $3, paid = $4, private = $5 WHERE gift_id = $1 AND id = $6`,
          [...values, data.id],
        )
      : await client.query(
          `INSERT INTO crm_gift_contributions (gift_id, name, amount_cents, paid, private) VALUES ($1, $2, $3, $4, $5)`,
          values,
        );
    if (!done.rowCount) throw new AppError("NOT_FOUND", "Cette contribution est introuvable.");
    await client.query(`UPDATE crm_gifts SET shared = true WHERE id = $1`, [data.giftId]);
    await emit(client, actor, "contribution");
    return read(client, data.giftId);
  });
}

export async function removeContribution(db: Queryable, id: string, actor: Actor): Promise<Gift> {
  return withTransaction(db, async (client) => {
    const row = (await client.query<{ gift_id: string }>(`DELETE FROM crm_gift_contributions WHERE id = $1 RETURNING gift_id`, [id]))
      .rows[0];
    if (!row) throw new AppError("NOT_FOUND", "Cette contribution est introuvable.");
    await emit(client, actor, "contribution");
    return read(client, row.gift_id);
  });
}

/** Relier une dépense déjà relevée (ou la délier). Aucune opération n'est créée ni modifiée dans Finances. */
export async function linkGiftExpense(db: Queryable, input: z.input<typeof giftExpenseInput>, actor: Actor): Promise<Gift> {
  const data = giftExpenseInput.parse(input);
  return withTransaction(db, async (client) => {
    await lockGift(client, data.id);
    if (data.expenseId) {
      const ok = await client.query(
        `SELECT 1 FROM finance_transactions t JOIN items i ON i.id = t.item_id AND i.archived_at IS NULL
          WHERE t.item_id = $1 AND t.amount_cents < 0 AND NOT t.transfer AND NOT t.starting_balance`,
        [data.expenseId],
      );
      if (!ok.rowCount) throw new AppError("INVALID_INPUT", "Choisis une dépense déjà relevée dans Finances.");
    }
    await client.query(`UPDATE crm_gifts SET expense_item_id = $2 WHERE id = $1`, [data.id, data.expenseId]);
    await emit(client, actor, "expense");
    return read(client, data.id);
  });
}

export async function giftExpenseCandidates(db: Queryable, id: string, today = localDate()): Promise<ExpenseCandidate[]> {
  const gift = z.uuid().safeParse(id).success ? await read(db, id) : undefined;
  if (!gift) throw new AppError("NOT_FOUND", "Ce cadeau est introuvable.");
  // L'achat précède la date du cadeau : on cherche autour de cette date, sans dépasser aujourd'hui.
  const around = gift.givenOn ?? (gift.targetDate && gift.targetDate < today ? gift.targetDate : today);
  return expensesNear(db, {
    around: startOfLocalDay(around),
    amountCents: gift.budgetEur === null ? null : Math.round(gift.budgetEur * 100),
    words: gift.title
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter((w) => w.length > 3),
  });
}

export async function giftLeadDays(db: Queryable, personIds: string[]): Promise<Map<string, number>> {
  const rows = await db.query<{ person_id: string; d: number }>(
    `SELECT person_id, gift_lead_days AS d FROM crm_person_reminders WHERE person_id = ANY($1::uuid[]) AND gift_lead_days IS NOT NULL`,
    [personIds],
  );
  return new Map(rows.rows.map((r) => [r.person_id, r.d]));
}

export async function setGiftLead(db: Queryable, input: z.input<typeof giftLeadInput>, actor: Actor): Promise<{ days: number | null }> {
  const data = giftLeadInput.parse(input);
  return withTransaction(db, async (client) => {
    const known = await client.query(
      `SELECT 1 FROM crm_people p JOIN items i ON i.id = p.item_id AND i.archived_at IS NULL WHERE p.item_id = $1`,
      [data.personId],
    );
    if (!known.rowCount) throw new AppError("NOT_FOUND", "Fiche introuvable.");
    await client.query(
      `INSERT INTO crm_person_reminders (person_id, gift_lead_days) VALUES ($1, $2)
       ON CONFLICT (person_id) DO UPDATE SET gift_lead_days = EXCLUDED.gift_lead_days`,
      [data.personId, data.days],
    );
    await emit(client, actor, "lead");
    return { days: data.days };
  });
}
