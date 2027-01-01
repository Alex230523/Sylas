import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { withTransaction } from "@/lib/db";
import { createItem } from "@/lib/items/items";
import { linkItems } from "@/lib/items/links";
import { addDays, localDate } from "@/lib/time";
import { parseFicheRef, type Fiche } from "@/lib/fiche";
import { readFiche } from "@/domains/cockpit/fiches";
import { createTaskFromMail } from "@/domains/mail/mail-tasks";
import { acceptProposals, retryFailedWrites } from "@/domains/finances/proposals";
import { createTask, getTask, postponeTask, updateTask } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Plan unique 22 : les fenêtres « Tâche », « Mail » et « À valider » contre une vraie base — une
 * occurrence reportée sans déplacer la série, une tâche liée jamais créée deux fois, un lot de
 * catégories validé dans son seul périmètre, et seules les écritures en échec relancées. Données fictives.
 */
let db: TestDatabase;
const today = localDate();
const ref = (value: string) => parseFicheRef(value)!;
const fact = (fiche: Fiche, label: string) => fiche.facts.find((f) => f.label === label)?.value;
const count = async (sql: string, values: unknown[] = []) => Number((await db.pool.query<{ n: string }>(sql, values)).rows[0]!.n);

beforeAll(async () => {
  db = await createTestDatabase("fiches22");
  await db.pool.query(
    `INSERT INTO connectors (id, kind, label, enabled, config) VALUES
       ('mail-22', 'gmail', 'Gmail 22', true, '{"address":"alex@example.test","provider":"google"}'),
       ('actual-22', 'actual-budget', 'Budget 22', true, '{"budgetName":"Budget perso"}')`,
  );
  await db.pool.query(`UPDATE connectors SET status = 'ok' WHERE id = 'mail-22'`);
});

afterAll(async () => {
  await db?.drop();
});

async function mail(
  key: string,
  subject: string,
  body: string,
  options: {
    type?: string;
    dueOn?: string | null;
    urgency?: number;
    contextId?: string | null;
    needsReply?: boolean;
    summary?: string | null;
    attachments?: unknown[];
  } = {},
) {
  const item = await createItem(
    db.pool,
    { kind: "mail", title: subject, source: "mail-22", externalId: key, contextId: options.contextId ?? null },
    "connector:mail-22",
  );
  await db.pool.query(
    `INSERT INTO mail_messages (item_id, connector_id, provider_id, thread_id, folder, from_name, from_address, subject, body_text, attachments, received_at)
     VALUES ($1, 'mail-22', $2, $2, 'inbox', 'Camille Exemple', 'camille@example.test', $3, $4, $5, now())`,
    [item.id, key, subject, body, JSON.stringify(options.attachments ?? [])],
  );
  await db.pool.query(
    `INSERT INTO mail_triage (item_id, status, type, urgency, method, summary, due_on, needs_reply) VALUES ($1, 'done', $2, $3, 'ai', $4, $5, $6)`,
    [item.id, options.type ?? "action", options.urgency ?? 2, options.summary ?? null, options.dueOn ?? null, options.needsReply ?? false],
  );
  return item.id;
}

describe("tâche (plan unique 22)", () => {
  it("« Reporter à demain » une tâche répétée ne déplace que cette occurrence : la suivante revient à la date de la série", async () => {
    const series = addDays(today, 1);
    const task = await createTask(db.pool, { title: "Payer l'électricité (essai 22)", dueOn: series, recurrence: "FREQ=MONTHLY" }, "owner");
    const moved = await postponeTask(db.pool, task.id, addDays(series, 1), "owner", today);
    expect(moved).toMatchObject({ dueOn: addDays(series, 1), seriesDueOn: series });
    // Reporter encore garde la date d'origine de la série.
    expect(await postponeTask(db.pool, task.id, addDays(series, 2), "owner", today)).toMatchObject({ seriesDueOn: series });
    const fiche = await readFiche(db.pool, ref(`tache:${task.id}`), today);
    expect(fact(fiche, "Répétition")).toMatch(/^chaque mois · cette fois reportée, la série reste au /);

    await updateTask(db.pool, task.id, { status: "done" }, "owner", today);
    const next = (
      await db.pool.query<{ id: string }>(
        `SELECT t.item_id AS id FROM tasks t JOIN items i ON i.id = t.item_id WHERE i.title = $1 AND t.status = 'todo'`,
        ["Payer l'électricité (essai 22)"],
      )
    ).rows[0]!;
    const [y, m, d] = series.split("-").map(Number) as [number, number, number];
    const nextMonth = new Date(Date.UTC(y, m, Math.min(d, new Date(Date.UTC(y, m + 1, 0)).getUTCDate())));
    expect((await getTask(db.pool, next.id, today))!).toMatchObject({ dueOn: nextMonth.toISOString().slice(0, 10), seriesDueOn: null });
  });

  it("une date changée depuis la tâche déplace la série ; une tâche planifiée reporte sa planification ; une tâche faite ne se reporte pas", async () => {
    const weekly = await createTask(db.pool, { title: "Hebdo (essai 22)", dueOn: addDays(today, 1), recurrence: "FREQ=WEEKLY" }, "owner");
    await postponeTask(db.pool, weekly.id, addDays(today, 2), "owner", today);
    expect(await updateTask(db.pool, weekly.id, { dueOn: addDays(today, 4) }, "owner", today)).toMatchObject({ seriesDueOn: null });
    const planned = await createTask(db.pool, { title: "Planifiée (essai 22)", plannedOn: today }, "owner");
    expect(await postponeTask(db.pool, planned.id, addDays(today, 1), "owner", today)).toMatchObject({
      plannedOn: addDays(today, 1),
      dueOn: null,
    });
    await expect(postponeTask(db.pool, planned.id, addDays(today, -1), "owner", today)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await updateTask(db.pool, planned.id, { status: "done" }, "owner", today);
    await expect(postponeTask(db.pool, planned.id, addDays(today, 1), "owner", today)).rejects.toMatchObject({ code: "CONFLICT" });
    const fiche = await readFiche(db.pool, ref(`tache:${planned.id}`), today);
    expect(fiche).toMatchObject({ primary: null, secondary: null });
    expect(fiche.unavailable).toEqual([
      { label: "Marquer faite", reason: "la tâche est déjà faite" },
      { label: "Reporter à demain", reason: "la tâche est déjà faite" },
    ]);
  });

  it("tâche complète : montant et facture du mail d'origine, sortie retrouvée en banque, contexte, origine, répétition ; partielle sans rien deviner", async () => {
    const bill = await mail(
      "t22-f",
      "Facture d'électricité (essai 22)",
      "Montant à payer : 98,00 €\nCommunication : +++123/4567/89002+++",
      { type: "facture", dueOn: addDays(today, 5) },
    );
    const task = await createTask(
      db.pool,
      {
        title: "Payer la facture d'électricité (essai 22)",
        dueOn: today,
        dueTime: "18:00",
        contextId: "perso",
        recurrence: "FREQ=MONTHLY",
      },
      "automation:mail-vers-tache",
    );
    await linkItems(db.pool, { fromItemId: task.id, toItemId: bill, relation: "created_from" }, "automation:mail-vers-tache");
    const outflow = await createItem(
      db.pool,
      { kind: "transaction", title: "Énergie Exemple", source: "actual-22", externalId: "t22" },
      "connector:actual-22",
    );
    await db.pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, notes, fingerprint)
       VALUES ($1, 'actual-22', 't22', 'compte', $2, -9800, 'Énergie Exemple', '+++123/4567/89002+++', 't22')`,
      [outflow.id, today],
    );
    const fiche = await readFiche(db.pool, ref(`tache:${task.id}`), today);
    expect(fiche).toMatchObject({
      tag: "Tâche",
      when: "Aujourd'hui, 18:00",
      primary: { kind: "call", label: "Marquer faite", path: `/api/tasks/${task.id}`, body: { status: "done" } },
      secondary: {
        kind: "call",
        label: "Reporter à demain",
        path: `/api/tasks/${task.id}/reporter`,
        method: "POST",
        body: { to: addDays(today, 1) },
      },
      unavailable: [],
    });
    expect(fact(fiche, "Montant")).toMatch(/^98,00\s€$/);
    expect(fact(fiche, "Contexte")).toBe("Perso");
    expect(fact(fiche, "Créée")).toBe("par SYLAS (règle automatique), depuis le mail « Facture d'électricité (essai 22) »");
    expect(fact(fiche, "Répétition")).toBe("chaque mois");
    expect(fiche.links).toContainEqual({ kind: "Facture", label: "Facture d'électricité (essai 22)", fiche: `echeance:${bill}` });
    expect(fiche.links).toContainEqual(expect.objectContaining({ kind: "Finances", href: `/finances/transactions/${outflow.id}` }));
    expect(fiche.links).toContainEqual({ kind: "Concentration", label: "Travailler dessus", href: `/concentration?tache=${task.id}` });

    const bare = await createTask(db.pool, { title: "Sans rien (essai 22)" }, "owner");
    const partial = await readFiche(db.pool, ref(`tache:${bare.id}`), today);
    expect(partial.when).toBe("Sans date");
    expect(fact(partial, "Créée")).toBe("par toi");
    for (const label of ["Montant", "Contexte", "Répétition", "Échéance"]) expect(fact(partial, label)).toBeUndefined();
    expect(partial.links.map((l) => l.kind)).not.toContain("Facture");
  });
});

describe("mail (plan unique 22)", () => {
  it("mail complet : priorité, résumé, pièce jointe, échéance, réponse prête, projet ; la tâche liée se crée une seule fois", async () => {
    const id = await mail("m22", "Re: Feuille de match à renvoyer (essai 22)", "Bonjour, la feuille en pièce jointe.", {
      urgency: 4,
      dueOn: addDays(today, 2),
      contextId: "tigerstorm",
      needsReply: true,
      summary: "Signer la feuille et la renvoyer (essai 22)",
      attachments: [{ id: "pj1", filename: "Feuille-de-match.pdf", mimeType: "application/pdf", size: 20480, inline: false }],
    });
    await db.pool.query(
      `INSERT INTO mail_drafts (mail_item_id, to_addresses, subject, body, ai_generated, message_id_header) VALUES ($1, '[{"name":null,"address":"camille@example.test"}]', 'Re: Feuille', 'Voici la feuille signée.', true, '<essai-22@example.test>')`,
      [id],
    );
    const fiche = await readFiche(db.pool, ref(`mail:${id}`), today);
    expect(fiche).toMatchObject({
      tag: "Échéance",
      when: expect.stringMatching(/^Camille Exemple · reçu aujourd'hui à \d{2}:\d{2} · critique$/),
      primary: { kind: "link", label: "Relire la réponse", href: `/mails/${id}#reponse` },
      secondary: { kind: "link", label: "Ouvrir le mail", href: `/mails/${id}` },
      unavailable: [],
    });
    expect(fact(fiche, "En résumé")).toBe("Signer la feuille et la renvoyer (essai 22)");
    expect(fact(fiche, "Pièce jointe")).toBe("Feuille-de-match.pdf");
    expect(fact(fiche, "Réponse prête")).toBe("oui, à relire (préparée par SYLAS)");
    expect(fiche.links).toContainEqual({ kind: "Projet", label: "Tigerstorm", href: "/projets/tigerstorm" });
    expect(fiche.links).toContainEqual({
      kind: "Tâche",
      label: "Créer « Signer la feuille et la renvoyer (essai 22) »",
      call: { path: `/api/mails/${id}/tache`, method: "POST", body: {} },
    });

    const tasks = () => count(`SELECT count(*) AS n FROM item_links WHERE to_item_id = $1 AND relation = 'created_from'`, [id]);
    const [first, second] = await Promise.all([createTaskFromMail(db.pool, id, "owner"), createTaskFromMail(db.pool, id, "owner")]);
    expect(first.id).toBe(second.id);
    expect([first.created, second.created].sort()).toEqual([false, true]);
    expect(await tasks()).toBe(1);
    expect((await getTask(db.pool, first.id, today))!).toMatchObject({ contextId: "tigerstorm", dueOn: addDays(today, 2), importance: 4 });
    // La tâche existante remplace le geste de création.
    expect((await readFiche(db.pool, ref(`mail:${id}`), today)).links).toContainEqual({
      kind: "Tâche",
      label: "Signer la feuille et la renvoyer (essai 22)",
      fiche: `tache:${first.id}`,
    });
  });

  it("mail partiel : sans réponse prête ni projet ; pièce jointe indisponible quand le fournisseur l'a supprimée ou que le compte est débranché", async () => {
    const id = await mail("p22", "Info (essai 22)", "Pour info.", {
      contextId: "perso",
      attachments: [{ id: "pj2", filename: "Annexe.pdf", mimeType: "application/pdf", size: 1024, inline: false }],
    });
    const fiche = await readFiche(db.pool, ref(`mail:${id}`), today);
    expect(fiche).toMatchObject({ tag: "Mail", primary: null, secondary: { label: "Ouvrir le mail" } });
    expect(fiche.unavailable).toEqual([{ label: "Relire la réponse", reason: "ce mail n'attend pas de réponse" }]);
    expect(fiche.links.map((l) => l.kind)).not.toContain("Projet");
    expect(fact(fiche, "Réponse prête")).toBeUndefined();
    expect(fact(fiche, "Pièce jointe")).toBe("Annexe.pdf");

    await db.pool.query(`UPDATE mail_messages SET removed_remotely_at = now() WHERE item_id = $1`, [id]);
    expect(fact(await readFiche(db.pool, ref(`mail:${id}`), today), "Pièce jointe")).toBe(
      "Annexe.pdf · indisponible : supprimée chez le fournisseur",
    );
    await db.pool.query(`UPDATE mail_messages SET removed_remotely_at = NULL WHERE item_id = $1`, [id]);
    await db.pool.query(`UPDATE connectors SET status = 'needs_auth' WHERE id = 'mail-22'`);
    expect(fact(await readFiche(db.pool, ref(`mail:${id}`), today), "Pièce jointe")).toBe(
      "Annexe.pdf · indisponible : compte mail débranché (Réglages › Mails)",
    );
    await db.pool.query(`UPDATE connectors SET status = 'ok' WHERE id = 'mail-22'`);
  });
});

describe("à valider (plan unique 22)", () => {
  const transaction = async (key: string, label: string, cents: number, category: string, confidence: number) => {
    const item = await createItem(
      db.pool,
      { kind: "transaction", title: label, source: "actual-22", externalId: key },
      "connector:actual-22",
    );
    await db.pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint,
                                         suggestion_status, suggested_category_remote_id, suggestion_confidence, suggested_at)
       VALUES ($1, 'actual-22', $2, 'compte', $3, $4, $5, $2, 'proposed', $6, $7, now())`,
      [item.id, key, today, cents, label, category, confidence],
    );
    return item.id;
  };

  it("le lot : provenance, volume, sûres et à regarder, catégories, coût IA ; tout valider le seul lot montré, les échecs restent", async () => {
    await db.pool.query(`INSERT INTO finance_accounts (connector_id, remote_id, name) VALUES ('actual-22', 'compte', 'Compte courant')`);
    await db.pool.query(
      `INSERT INTO finance_categories (connector_id, remote_id, name, group_name) VALUES ('actual-22', 'courses', 'Courses', 'Vie'), ('actual-22', 'transport', 'Transport', 'Vie')`,
    );
    const a = await transaction("v1", "Supermarché Exemple", -4520, "courses", 0.97);
    const b = await transaction("v2", "Boulangerie Exemple", -420, "courses", 0.93);
    const c = await transaction("v3", "Paiement Exemple SPRL", -1500, "transport", 0.62);
    await db.pool.query(
      `INSERT INTO ai_calls (purpose, model, status, cost_usd, cost_eur, actor) VALUES ('transactions', 'claude-haiku', 'ok', 0.01, 0.012, 'automation:classement-transactions')`,
    );
    const fiche = await readFiche(db.pool, ref("valider:classement"), today);
    expect(fiche).toMatchObject({ tag: "À valider", title: expect.stringMatching(/^Classer 3 transactions de /), unavailable: [] });
    expect(fiche.when).toMatch(/^Proposé par SYLAS aujourd'hui à \d{2}:\d{2}$/);
    expect(fact(fiche, "Provenance")).toBe("Claude, classement des dépenses · Budget perso");
    expect(fact(fiche, "Volume")).toMatch(/^3 transactions · −64,40\s€$/);
    expect(fact(fiche, "Sûres")).toBe("2 sur 3 (au moins 90 %)");
    expect(fact(fiche, "À regarder")).toMatch(/^1 : « Paiement Exemple SPRL » −15,00\s€ → Transport \(62 %\)$/);
    expect(fact(fiche, "Catégories")).toBe("Courses 2, Transport 1");
    expect(fact(fiche, "Coût IA")).toMatch(/^0,01\s€$/);
    expect(fiche.links[0]).toMatchObject({ kind: "Finances", href: `/finances/revue?mois=${today.slice(0, 7)}` });
    expect(fiche.primary).toMatchObject({
      kind: "confirm",
      label: "Tout valider",
      confirmLabel: "Valider les 3",
      path: "/api/finances/propositions",
    });
    const scope = (fiche.primary as { scope: string[]; body: { itemIds: string[] } }).scope;
    expect(scope[2]).toMatch(/^1 à regarder : « Paiement Exemple SPRL »/);
    expect(fiche.secondary).toMatchObject({ kind: "link", label: "Voir une par une", href: "/finances/transactions?vue=a-classer" });

    // Une proposition arrivée après l'ouverture n'est pas dans le lot ; une autre a été écartée entre-temps : un échec, pas une panne.
    const late = await transaction("v4", "Arrivée après (essai 22)", -100, "courses", 0.99);
    await db.pool.query(`UPDATE finance_transactions SET suggestion_status = 'rejected' WHERE item_id = $1`, [b]);
    const result = await acceptProposals(db.pool, (fiche.primary as { body: { itemIds: string[] } }).body.itemIds, "owner");
    expect(result).toMatchObject({ accepted: 2, failed: [{ itemId: b }] });
    expect(result.notice).toMatch(/^2 catégories validées ; 1 échec/);
    const status = async (id: string) =>
      (await db.pool.query<{ s: string }>(`SELECT suggestion_status AS s FROM finance_transactions WHERE item_id = $1`, [id])).rows[0]!.s;
    expect([await status(a), await status(c), await status(late)]).toEqual(["accepted", "accepted", "proposed"]);
    expect(await count(`SELECT count(*) AS n FROM finance_category_outbox WHERE status = 'pending'`)).toBe(2);
    // Relue, la fenêtre ne propose plus que ce qui reste.
    expect((await readFiche(db.pool, ref("valider:classement"), today)).title).toBe(
      `Classer 1 transaction de ${new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "Europe/Brussels" }).format(new Date())}`,
    );
  });

  it("seules les écritures en échec repartent, une fois ; sans proposition, la fenêtre le dit", async () => {
    await db.pool.query(`UPDATE finance_transactions SET suggestion_status = 'rejected' WHERE suggestion_status = 'proposed'`);
    // Deux écritures envoyées, une abandonnée après dix essais.
    await db.pool.query(
      `UPDATE finance_category_outbox SET status = 'sent', done_at = now() WHERE id = (SELECT min(id) FROM finance_category_outbox WHERE status = 'pending')`,
    );
    await db.pool.query(
      `UPDATE finance_category_outbox SET status = 'failed', attempts = 10, last_error = 'Actual injoignable', done_at = now() WHERE status = 'pending'`,
    );
    const fiche = await readFiche(db.pool, ref("valider:classement"), today);
    expect(fiche).toMatchObject({
      title: "Catégories à réécrire dans Actual",
      when: "Aucune proposition en attente",
      primary: { kind: "call", label: "Réessayer les échecs", path: "/api/finances/ecritures", reload: true },
      secondary: null,
    });
    expect(fact(fiche, "Écritures en échec")).toMatch(/^1 : « .* » — Actual ne répondait pas$/);
    expect(fiche.unavailable).toEqual([{ label: "Tout valider", reason: "aucune catégorie proposée en attente" }]);

    const sent = await count(`SELECT count(*) AS n FROM finance_category_outbox WHERE status = 'sent'`);
    expect(await withTransaction(db.pool, (client) => retryFailedWrites(client, "owner"))).toMatchObject({ retried: 1 });
    expect(await count(`SELECT count(*) AS n FROM finance_category_outbox WHERE status = 'pending' AND attempts = 0`)).toBe(1);
    expect(await count(`SELECT count(*) AS n FROM finance_category_outbox WHERE status = 'sent'`)).toBe(sent);
    expect(await retryFailedWrites(db.pool, "owner")).toMatchObject({ retried: 0, notice: "Aucune écriture en échec." });
    expect(await readFiche(db.pool, ref("valider:classement"), today)).toMatchObject({
      title: "Rien à valider",
      primary: null,
      secondary: null,
    });
  });
});
