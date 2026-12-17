import { z } from "zod";
import { localDaySchema } from "../../lib/dates";
import { withTransaction, type Queryable } from "../../lib/db";
import type { Actor } from "../../lib/audit/audit";
import { AppError } from "../../lib/errors";
import { emitEvent } from "../../lib/events/events";
import { getItem } from "../../lib/items/items";
import { linkItems } from "../../lib/items/links";
import { localDate } from "../../lib/time";
import { createTask, setTaskStatus } from "../tasks/tasks";
import { loanTaskTitle, type LoanDirection } from "./format";

/**
 * Prêts (lot 8, ADR 0034) : un livre ou un objet prêté par Alex (« out ») ou
 * à Alex (« in »), à une personne du CRM ou à un nom tapé. Avec une date de
 * retour, une tâche de rappel naît avec le prêt (reliée à l'objet et à la
 * personne) ; rendre le prêt la coche. La règle « Prêts en retard » prévient
 * une fois quand la date est passée.
 */
export type Loan = {
  id: string;
  itemId: string;
  itemTitle: string;
  itemKind: "book" | "object";
  direction: LoanDirection;
  personId: string | null;
  personName: string;
  lentOn: string;
  dueOn: string | null;
  returnedOn: string | null;
  taskId: string | null;
};

export const loanInputSchema = z
  .object({
    direction: z.enum(["out", "in"]).default("out"),
    personId: z.uuid().nullish(),
    personName: z.string().trim().max(200).nullish(),
    lentOn: localDaySchema.optional(),
    dueOn: localDaySchema.nullish(),
  })
  .refine((l) => l.personId || l.personName, { message: "à qui ? choisis une personne ou écris un nom", path: ["personName"] });

type Row = {
  id: string;
  item_id: string;
  item_title: string;
  item_kind: "book" | "object";
  direction: LoanDirection;
  person_item_id: string | null;
  person_name: string;
  lent_on: string;
  due_on: string | null;
  returned_on: string | null;
  task_item_id: string | null;
};

const SELECT = `SELECT l.id, l.item_id, i.title AS item_title, i.kind AS item_kind, l.direction, l.person_item_id, l.person_name,
       l.lent_on::text, l.due_on::text, l.returned_on::text, l.task_item_id
  FROM loans l JOIN items i ON i.id = l.item_id`;

function toLoan(r: Row): Loan {
  return {
    id: r.id,
    itemId: r.item_id,
    itemTitle: r.item_title,
    itemKind: r.item_kind,
    direction: r.direction,
    personId: r.person_item_id,
    personName: r.person_name,
    lentOn: r.lent_on,
    dueOn: r.due_on,
    returnedOn: r.returned_on,
    taskId: r.task_item_id,
  };
}

export async function listLoans(db: Queryable, options: { open?: boolean; itemId?: string } = {}): Promise<Loan[]> {
  return (
    await db.query<Row>(
      `${SELECT} WHERE i.archived_at IS NULL AND ($1::boolean IS NULL OR (l.returned_on IS NULL) = $1) AND ($2::uuid IS NULL OR l.item_id = $2)
        ORDER BY l.returned_on DESC NULLS FIRST, l.due_on NULLS LAST, l.lent_on DESC LIMIT 500`,
      [options.open ?? null, options.itemId ?? null],
    )
  ).rows.map(toLoan);
}

/** Prête (ou emprunte) un livre ou un objet ; avec une date de retour, la tâche de rappel naît avec le prêt. */
export async function openLoan(
  db: Queryable,
  itemId: string,
  input: z.input<typeof loanInputSchema>,
  actor: Actor,
  today = localDate(),
): Promise<string> {
  const data = loanInputSchema.parse(input);
  return withTransaction(db, async (client) => {
    const item = await getItem(client, itemId);
    if (!item || item.archived_at || (item.kind !== "book" && item.kind !== "object"))
      throw new AppError("NOT_FOUND", "livre ou objet introuvable");
    let personName = data.personName ?? "";
    if (data.personId) {
      const person = await getItem(client, data.personId);
      if (!person || person.kind !== "person" || person.archived_at) throw new AppError("NOT_FOUND", "personne introuvable");
      personName = person.title;
    }
    const lentOn = data.lentOn ?? today;
    if (data.dueOn && data.dueOn < lentOn) throw new AppError("INVALID_INPUT", "le retour doit suivre le prêt");
    // Verrou : deux prêts simultanés du même objet, la base n'en garde qu'un (index unique), mais l'erreur doit être lisible.
    const open = await client.query(`SELECT 1 FROM loans WHERE item_id = $1 AND returned_on IS NULL FOR UPDATE`, [itemId]);
    if (open.rowCount) throw new AppError("CONFLICT", "déjà prêté : note d'abord le retour");
    let taskId: string | null = null;
    if (data.dueOn) {
      const task = await createTask(
        client,
        {
          title: loanTaskTitle(data.direction, item.title, personName).slice(0, 300),
          dueOn: data.dueOn,
          contextId: item.context_id ?? null,
        },
        actor,
      );
      taskId = task.id;
      await linkItems(client, { fromItemId: task.id, toItemId: itemId, relation: "involves" }, actor);
      if (data.personId) await linkItems(client, { fromItemId: task.id, toItemId: data.personId, relation: "involves" }, actor);
    }
    const loan = (
      await client.query<{ id: string }>(
        `INSERT INTO loans (item_id, direction, person_item_id, person_name, lent_on, due_on, task_item_id) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
        [itemId, data.direction, data.personId ?? null, personName.slice(0, 200), lentOn, data.dueOn ?? null, taskId],
      )
    ).rows[0]!;
    if (data.personId) await linkItems(client, { fromItemId: itemId, toItemId: data.personId, relation: "involves" }, actor);
    await emitEvent(client, {
      type: "inventory.loan_opened",
      actor,
      itemId,
      payload: { direction: data.direction, withTask: taskId !== null },
    });
    return loan.id;
  });
}

/** Le livre ou l'objet est revenu (ou rendu) : le prêt se ferme et sa tâche se coche. */
export async function closeLoan(db: Queryable, loanId: string, actor: Actor, today = localDate()): Promise<void> {
  if (!z.uuid().safeParse(loanId).success) throw new AppError("NOT_FOUND", "prêt introuvable");
  await withTransaction(db, async (client) => {
    const row = (await client.query<Row>(`${SELECT} WHERE l.id = $1 FOR UPDATE OF l`, [loanId])).rows[0];
    if (!row) throw new AppError("NOT_FOUND", "prêt introuvable");
    if (row.returned_on) throw new AppError("CONFLICT", "ce prêt est déjà rendu");
    const returnedOn = today < row.lent_on ? row.lent_on : today;
    await client.query(`UPDATE loans SET returned_on = $2 WHERE id = $1`, [loanId, returnedOn]);
    if (row.task_item_id) {
      const task = await getItem(client, row.task_item_id);
      if (task && !task.archived_at) {
        const status = (await client.query<{ status: string }>(`SELECT status FROM tasks WHERE item_id = $1`, [row.task_item_id])).rows[0]
          ?.status;
        if (status && status !== "done" && status !== "cancelled") await setTaskStatus(client, row.task_item_id, "done", actor, today);
      }
    }
    await emitEvent(client, {
      type: "inventory.loan_closed",
      actor,
      itemId: row.item_id,
      payload: { direction: row.direction, late: row.due_on !== null && returnedOn > row.due_on },
    });
  });
}

/** Prêts dont la date de retour est passée et qui n'ont pas encore été signalés pour cette date. */
export async function overdueLoans(db: Queryable, today: string): Promise<Loan[]> {
  return (
    await db.query<Row>(
      `${SELECT} WHERE i.archived_at IS NULL AND l.returned_on IS NULL AND l.due_on < $1::date
          AND l.overdue_notified_for IS DISTINCT FROM l.due_on ORDER BY l.due_on`,
      [today],
    )
  ).rows.map(toLoan);
}

export async function markOverdueNotified(db: Queryable, loanId: string, dueOn: string): Promise<boolean> {
  const updated = await db.query(
    `UPDATE loans SET overdue_notified_for = $2 WHERE id = $1 AND overdue_notified_for IS DISTINCT FROM $2::date`,
    [loanId, dueOn],
  );
  return (updated.rowCount ?? 0) > 0;
}
