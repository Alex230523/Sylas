import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAction } from "@/actions/run";
import { listAudit } from "@/lib/audit/audit";
import { generateKey, parseKeyring } from "@/lib/crypto/field-encryption";
import { listEvents } from "@/lib/events/events";
import { createItem, getItem } from "@/lib/items/items";
import { linkItems, listLinks } from "@/lib/items/links";
import { mergePeople, undoMerge } from "@/domains/crm/merge";
import { createPerson } from "@/domains/crm/people";
import { storeInVault } from "@/domains/documents/documents";
import {
  counterpartChoices,
  createCharge,
  createLease,
  createLoan,
  createProperty,
  getProperty,
  listCharges,
  listLeases,
  listLoans,
  listProperties,
  propertyBook,
  propertyDocumentCandidates,
  propertyDocuments,
  realEstateWorth,
  removeCharge,
  removeLease,
  removeLoan,
  removeProperty,
  updateCharge,
  updateLease,
  updateLoan,
  updateProperty,
} from "@/domains/finances/properties";
import {
  createIssue,
  getIssue,
  issueDocuments,
  listIssues,
  openIssueCounts,
  removeIssue,
  updateIssue,
} from "@/domains/finances/property-issues";
import { propertyFacts } from "@/domains/finances/property-facts";
import { ledgerTotals, missingRents } from "@/domains/finances/property-ledger-format";
import {
  createMovement,
  createRule,
  listMovements,
  listRules,
  removeMovement,
  removeRule,
  transactionCandidates,
} from "@/domains/finances/property-ledger";
import { monthlyPaymentCents, outstandingCents } from "@/domains/finances/property-loan";
import { getTask } from "@/domains/tasks/tasks";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Biens immobiliers (ADR 0068) contre une vraie base : fiche, case « j'utilise
 * ce logement », baux et contact qui loue, charges, année d'un bien, documents
 * reliés, actions. Adresses, noms et montants fictifs.
 */
let db: TestDatabase;
const keyring = parseKeyring(`test:${generateKey()}`);
const today = "2027-03-15";

beforeAll(async () => {
  db = await createTestDatabase("biens_immobiliers");
});

afterAll(async () => {
  await db?.drop();
});

describe("fiche d'un bien", () => {
  it("crée un élément « property » : projet par défaut, cherchable, événement sans contenu", async () => {
    const id = await createProperty(
      db.pool,
      { name: "Appartement fictif", city: "Bruxelles", postalCode: "1000", region: "bruxelles" },
      "owner",
    );
    const property = (await getProperty(db.pool, id))!;
    expect(property).toMatchObject({
      name: "Appartement fictif",
      kind: "appartement",
      role: "owner",
      stage: "projet",
      usedByMe: false,
      country: "BE",
      region: "bruxelles",
      sharePct: 100,
      priceCents: null,
    });
    const item = (await getItem(db.pool, id))!;
    expect(item).toMatchObject({ kind: "property", title: "Appartement fictif", context_id: "perso" });
    const event = (await listEvents(db.pool, { type: "finance.property_changed", itemId: id }))[0]!;
    expect(event.payload).toEqual({ part: "property", action: "created", kind: "appartement" });
    expect(JSON.stringify(event.payload)).not.toContain("fictif");
  });

  it("modifie seulement ce qui est envoyé, coche « j'utilise ce logement », vide la région hors de Belgique", async () => {
    const id = await createProperty(
      db.pool,
      { name: "Maison fictive", kind: "maison", stage: "actif", region: "wallonie", price: 250000, fees: 30000.5, surfaceM2: 140 },
      "owner",
    );
    await updateProperty(db.pool, id, { usedByMe: true }, "owner");
    let property = (await getProperty(db.pool, id))!;
    expect(property).toMatchObject({
      usedByMe: true,
      kind: "maison",
      stage: "actif",
      priceCents: 250_000_00,
      feesCents: 30_000_50,
      surfaceM2: 140,
    });

    await updateProperty(db.pool, id, { name: "Maison renommée", price: null, country: "FR", notes: "Toit refait en 2020." }, "owner");
    property = (await getProperty(db.pool, id))!;
    expect(property).toMatchObject({
      name: "Maison renommée",
      priceCents: null,
      feesCents: 30_000_50,
      country: "FR",
      region: null,
      usedByMe: true,
    });
    expect(property.notes).toBe("Toit refait en 2020.");
    await expect(updateProperty(db.pool, id, {}, "owner")).rejects.toThrow();
    await expect(updateProperty(db.pool, "00000000-0000-4000-8000-000000000000", { usedByMe: false }, "owner")).rejects.toMatchObject({
      code: "NOT_FOUND",
    });
  });

  it("range les biens en cours avant les projets, puis les anciens", async () => {
    await createProperty(db.pool, { name: "Ancien studio fictif", stage: "ancien" }, "owner");
    const stages = (await listProperties(db.pool)).map((p) => p.stage);
    expect(stages).toEqual([...stages].sort((a, b) => ["actif", "projet", "ancien"].indexOf(a) - ["actif", "projet", "ancien"].indexOf(b)));
  });
});

describe("baux et contact qui loue", () => {
  it("relie le locataire des Contacts au bien, et le délie quand plus aucun bail ne le nomme", async () => {
    const propertyId = await createProperty(
      db.pool,
      { name: "Studio loué fictif", kind: "studio", stage: "actif", price: 120000 },
      "owner",
    );
    const tenant = await createPerson(db.pool, { givenName: "Camille", familyName: "Exemple", inICloud: false }, "owner");
    const other = await createPerson(db.pool, { givenName: "Noa", familyName: "Essai", inICloud: false }, "owner");
    expect((await counterpartChoices(db.pool)).map((c) => c.label)).toEqual(expect.arrayContaining(["Camille Exemple", "Noa Essai"]));

    const leaseId = await createLease(
      db.pool,
      propertyId,
      {
        counterpartId: tenant.id,
        startsOn: "2026-09-01",
        endsOn: "2029-08-31",
        rent: 650,
        charges: 40,
        deposit: 1300,
        depositKind: "compte_bloque",
      },
      "owner",
    );
    const lease = (await listLeases(db.pool, propertyId))[0]!;
    expect(lease).toMatchObject({
      id: leaseId,
      counterpartId: tenant.id,
      counterpartKind: "person",
      counterpartName: "Camille Exemple",
      kind: "residence_principale",
      rentCents: 650_00,
      chargesCents: 40_00,
      chargesKind: "provision",
      depositCents: 1_300_00,
      depositKind: "compte_bloque",
      endedOn: null,
    });
    // La fiche du contact montre le bien.
    expect((await listLinks(db.pool, tenant.id)).map((l) => [l.label, l.item.title])).toEqual([["Concerné par", "Studio loué fictif"]]);

    // Changer de locataire : l'ancien lien part, le nouveau arrive ; le reste du bail ne bouge pas.
    await updateLease(db.pool, leaseId, { counterpartId: other.id }, "owner");
    expect(await listLinks(db.pool, tenant.id)).toEqual([]);
    expect((await listLinks(db.pool, other.id)).map((l) => l.item.title)).toEqual(["Studio loué fictif"]);
    expect((await listLeases(db.pool, propertyId))[0]).toMatchObject({
      counterpartName: "Noa Essai",
      rentCents: 650_00,
      endsOn: "2029-08-31",
    });

    // Un départ se note ; le loyer change sans toucher aux dates.
    await updateLease(db.pool, leaseId, { endedOn: "2027-02-28", rent: 675.5 }, "owner");
    expect((await listLeases(db.pool, propertyId))[0]).toMatchObject({ endedOn: "2027-02-28", rentCents: 675_50, startsOn: "2026-09-01" });

    await removeLease(db.pool, leaseId, "owner");
    expect(await listLeases(db.pool, propertyId)).toEqual([]);
    expect(await listLinks(db.pool, other.id)).toEqual([]);
    const parts = (await listEvents(db.pool, { type: "finance.property_changed", itemId: propertyId })).map(
      (e) => `${(e.payload as { part: string }).part}:${(e.payload as { action: string }).action}`,
    );
    expect(parts).toEqual(expect.arrayContaining(["lease:created", "lease:updated", "lease:removed"]));
  });

  it("garde le lien tant qu'un autre bail du bien nomme le contact", async () => {
    const propertyId = await createProperty(db.pool, { name: "Garage fictif", kind: "garage", stage: "actif" }, "owner");
    const tenant = await createPerson(db.pool, { givenName: "Alix", familyName: "Test", inICloud: false }, "owner");
    const first = await createLease(db.pool, propertyId, { counterpartId: tenant.id, startsOn: "2025-01-01", rent: 80 }, "owner");
    const second = await createLease(db.pool, propertyId, { counterpartId: tenant.id, startsOn: "2026-01-01", rent: 90 }, "owner");
    await removeLease(db.pool, first, "owner");
    expect(await listLinks(db.pool, tenant.id)).toHaveLength(1);
    await removeLease(db.pool, second, "owner");
    expect(await listLinks(db.pool, tenant.id)).toEqual([]);
  });

  it("accepte un simple nom sans fiche, refuse un contact qui n'en est pas un et des dates à l'envers", async () => {
    const propertyId = await createProperty(db.pool, { name: "Kot fictif", kind: "kot", stage: "actif" }, "owner");
    await createLease(
      db.pool,
      propertyId,
      { counterpartName: "Étudiant sans fiche", kind: "etudiant", startsOn: "2026-09-15", rent: 420 },
      "owner",
    );
    expect((await listLeases(db.pool, propertyId))[0]).toMatchObject({
      counterpartId: null,
      counterpartName: "Étudiant sans fiche",
      kind: "etudiant",
    });

    await expect(
      createLease(db.pool, propertyId, { counterpartId: propertyId, startsOn: "2026-01-01", rent: 1 }, "owner"),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(
      createLease(db.pool, propertyId, { startsOn: "2026-01-01", endsOn: "2025-12-31", rent: 1 }, "owner"),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    const leaseId = (await listLeases(db.pool, propertyId))[0]!.id;
    await expect(updateLease(db.pool, leaseId, { endedOn: "2026-01-01" }, "owner")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      createLease(db.pool, "00000000-0000-4000-8000-000000000000", { startsOn: "2026-01-01", rent: 1 }, "owner"),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("charges et année d'un bien", () => {
  it("calcule ce que le bien rapporte à partir des baux en cours et des charges actives", async () => {
    const propertyId = await createProperty(
      db.pool,
      { name: "Appartement de rapport fictif", stage: "actif", price: 200000, fees: 25000 },
      "owner",
    );
    await createLease(
      db.pool,
      propertyId,
      { counterpartName: "Locataire fictif", startsOn: "2026-01-01", rent: 900, charges: 50 },
      "owner",
    );
    const insurance = await createCharge(db.pool, propertyId, { label: "Assurance incendie", category: "assurance", amount: 600 }, "owner");
    await createCharge(
      db.pool,
      propertyId,
      { label: "Copropriété", category: "copropriete", amount: 100, period: "mois", recoverable: true },
      "owner",
    );
    const old = await createCharge(
      db.pool,
      propertyId,
      { label: "Ancien syndic", category: "gestion", amount: 300, endsOn: "2026-12-31" },
      "owner",
    );

    // La plus lourde sur l'année d'abord.
    expect((await listCharges(db.pool, propertyId)).map((c) => c.label)).toEqual(["Copropriété", "Assurance incendie", "Ancien syndic"]);
    const entry = (await propertyBook(db.pool, today)).find((e) => e.property.id === propertyId)!;
    expect(entry.figures).toMatchObject({
      rentCents: 10_800_00,
      chargesCents: 600_00,
      recoverableCents: 1_200_00,
      netCents: 10_200_00,
      grossYieldPct: 4.8,
      netYieldPct: 4.5,
      runningLeases: 1,
    });

    await updateCharge(db.pool, insurance, { amount: 720 }, "owner");
    expect((await listCharges(db.pool, propertyId)).find((c) => c.id === insurance)).toMatchObject({
      amountCents: 720_00,
      label: "Assurance incendie",
      category: "assurance",
      period: "an",
      recoverable: false,
    });
    await expect(updateCharge(db.pool, old, { startsOn: "2027-01-01" }, "owner")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await removeCharge(db.pool, old, "owner");
    expect(await listCharges(db.pool, propertyId)).toHaveLength(2);
    await expect(removeCharge(db.pool, old, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});

describe("prêt et patrimoine (ADR 0069)", () => {
  it("garde le prêt d'un bien, compte la mensualité dans son année, refuse un prêt sur un bien loué", async () => {
    const before = await realEstateWorth(db.pool, today);
    const propertyId = await createProperty(
      db.pool,
      { name: "Maison à crédit fictive", kind: "maison", stage: "actif", price: 200000, fees: 25000, value: 240000, sharePct: 50 },
      "owner",
    );
    await createLease(db.pool, propertyId, { counterpartName: "Locataire fictif", startsOn: "2026-01-01", rent: 900 }, "owner");
    const loanId = await createLoan(db.pool, propertyId, { principal: 180000, ratePct: 3.5, months: 300 }, "owner");
    expect(await listLoans(db.pool, propertyId)).toEqual([
      { id: loanId, propertyId, label: "Prêt", principalCents: 180_000_00, ratePct: 3.5, months: 300, firstPaymentOn: null },
    ]);

    const payment = monthlyPaymentCents(180_000_00, 3.5, 300);
    let entry = (await propertyBook(db.pool, today)).find((e) => e.property.id === propertyId)!;
    expect(entry.cash).toMatchObject({
      paymentCents: payment,
      monthlyLeftCents: Math.round((10_800_00 - payment * 12) / 12),
      ownFundsCents: 45_000_00,
      outstandingCents: 180_000_00,
    });

    // Sans date de première mensualité, tout le capital est dû : (240 000 − 180 000) × 50 %.
    let worth = await realEstateWorth(db.pool, today);
    expect(worth.properties - before.properties).toBe(1);
    expect(worth.equityCents - before.equityCents).toBe(30_000_00);
    expect(worth.valueCents - before.valueCents).toBe(120_000_00);

    // Le prêt a commencé : le capital restant dû baisse, le reste ne bouge pas.
    await updateLoan(db.pool, loanId, { firstPaymentOn: "2026-01-05", label: "Banque fictive" }, "owner");
    const loan = (await listLoans(db.pool, propertyId))[0]!;
    expect(loan).toMatchObject({
      label: "Banque fictive",
      principalCents: 180_000_00,
      ratePct: 3.5,
      months: 300,
      firstPaymentOn: "2026-01-05",
    });
    const due = outstandingCents(loan, today);
    expect(due).toBeLessThan(180_000_00);
    worth = await realEstateWorth(db.pool, today);
    expect(worth.equityCents - before.equityCents).toBe(Math.round((240_000_00 - due) / 2));

    // Un projet ne compte pas dans le patrimoine.
    await updateProperty(db.pool, propertyId, { stage: "projet" }, "owner");
    expect((await realEstateWorth(db.pool, today)).equityCents).toBe(before.equityCents);

    await removeLoan(db.pool, loanId, "owner");
    entry = (await propertyBook(db.pool, today)).find((e) => e.property.id === propertyId)!;
    expect(entry.loans).toEqual([]);
    expect(entry.cash.paymentCents).toBe(0);
    await expect(removeLoan(db.pool, loanId, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const parts = (await listEvents(db.pool, { type: "finance.property_changed", itemId: propertyId })).map(
      (e) => `${(e.payload as { part: string }).part}:${(e.payload as { action: string }).action}`,
    );
    expect(parts).toEqual(expect.arrayContaining(["loan:created", "loan:updated", "loan:removed"]));

    const rented = await createProperty(db.pool, { name: "Appartement loué fictif", role: "tenant", stage: "actif" }, "owner");
    await expect(createLoan(db.pool, rented, { principal: 1000, ratePct: 3, months: 12 }, "owner")).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(createLoan(db.pool, propertyId, { principal: 0, ratePct: 3, months: 12 }, "owner")).rejects.toThrow();
  });

  it("passe par les actions de Finances", async () => {
    const { id } = await runAction(db.pool, { kind: "owner" }, "finances.property.create", {
      name: "Projet par action fictif",
      price: 150000,
    });
    const { id: loanId } = await runAction(db.pool, { kind: "owner" }, "finances.property_loan.create", {
      propertyId: id,
      principal: 120000,
      ratePct: 3,
      months: 240,
    });
    await runAction(db.pool, { kind: "owner" }, "finances.property_loan.update", { id: loanId, patch: { ratePct: 2.9 } });
    expect((await listLoans(db.pool, id))[0]).toMatchObject({ ratePct: 2.9, principalCents: 120_000_00, months: 240 });
    await runAction(db.pool, { kind: "owner" }, "finances.property_loan.remove", { id: loanId });
    expect(await listLoans(db.pool, id)).toEqual([]);
  });
});

describe("problèmes et travaux (ADR 0070)", () => {
  it("note un problème avec sa tâche, le relie à l'artisan, le règle : la tâche se termine", async () => {
    const propertyId = await createProperty(db.pool, { name: "Appartement à problèmes fictif", stage: "actif" }, "owner");
    const plumber = await createPerson(db.pool, { givenName: "Sacha", familyName: "Plombier", inICloud: false }, "owner");
    const issueId = await createIssue(
      db.pool,
      propertyId,
      { title: "Fuite fictive sous l'évier", kind: "degat", contactId: plumber.id },
      "owner",
      today,
    );

    let issue = (await getIssue(db.pool, issueId))!;
    expect(issue).toMatchObject({
      propertyId,
      propertyName: "Appartement à problèmes fictif",
      title: "Fuite fictive sous l'évier",
      kind: "degat",
      status: "ouvert",
      openedOn: today,
      resolvedOn: null,
      quoteCents: null,
      costCents: null,
      payer: null,
      contactId: plumber.id,
      contactName: "Sacha Plombier",
      taskClosed: false,
    });
    expect((await getItem(db.pool, issueId))!.kind).toBe("property_issue");
    const task = (await getTask(db.pool, issue.taskId!, today))!;
    expect(task.title).toBe("Fuite fictive sous l'évier (Appartement à problèmes fictif)");
    expect(task.status).toBe("todo");
    // Le bien contient le problème ; la tâche le suit ; la fiche de l'artisan le montre.
    const links = (await listLinks(db.pool, issueId)).map((l) => `${l.label}:${l.item.kind}`).sort();
    expect(links).toEqual(["Concerne:person", "Fait partie de:property", "Suivi par:task"]);
    expect((await listLinks(db.pool, plumber.id)).map((l) => l.item.title)).toEqual(["Fuite fictive sous l'évier"]);
    expect((await openIssueCounts(db.pool)).get(propertyId)).toBe(1);

    // Devis, puis coût et qui paie : le reste ne bouge pas.
    await updateIssue(db.pool, issueId, { quote: 400, status: "en_cours" }, "owner", today);
    await updateIssue(db.pool, issueId, { cost: 452.5, payer: "assurance" }, "owner", today);
    issue = (await getIssue(db.pool, issueId))!;
    expect(issue).toMatchObject({
      status: "en_cours",
      quoteCents: 400_00,
      costCents: 452_50,
      payer: "assurance",
      kind: "degat",
      contactId: plumber.id,
    });

    // Réglé : date d'aujourd'hui par défaut, tâche terminée, plus rien à régler sur le bien.
    await updateIssue(db.pool, issueId, { status: "regle" }, "owner", today);
    issue = (await getIssue(db.pool, issueId))!;
    expect(issue).toMatchObject({ status: "regle", resolvedOn: today, taskClosed: true });
    expect((await getTask(db.pool, issue.taskId!, today))!.status).toBe("done");
    expect((await openIssueCounts(db.pool)).get(propertyId)).toBeUndefined();

    // Rouvert : plus de date ; la tâche terminée le reste. Changer d'artisan déplace le lien.
    await updateIssue(db.pool, issueId, { status: "en_cours", contactId: null }, "owner", today);
    issue = (await getIssue(db.pool, issueId))!;
    expect(issue).toMatchObject({ status: "en_cours", resolvedOn: null, contactId: null, taskClosed: true });
    expect(await listLinks(db.pool, plumber.id)).toEqual([]);

    const parts = (await listEvents(db.pool, { type: "finance.property_changed", itemId: propertyId })).map(
      (e) => `${(e.payload as { part: string }).part}:${(e.payload as { action: string }).action}`,
    );
    expect(parts).toEqual(expect.arrayContaining(["issue:created", "issue:updated"]));
    const payloads = JSON.stringify(
      (await listEvents(db.pool, { type: "finance.property_changed", itemId: propertyId })).map((e) => e.payload),
    );
    expect(payloads).not.toMatch(/Fuite|Plombier|452/);
  });

  it("range les problèmes à régler d'abord, refuse des dates à l'envers et un contact qui n'en est pas un", async () => {
    const propertyId = await createProperty(db.pool, { name: "Maison à travaux fictive", kind: "maison", stage: "actif" }, "owner");
    const done = await createIssue(
      db.pool,
      propertyId,
      {
        title: "Chaudière fictive entretenue",
        kind: "entretien",
        status: "regle",
        openedOn: "2027-01-10",
        resolvedOn: "2027-01-12",
        cost: 120,
        payer: "moi",
      },
      "owner",
      today,
    );
    await createIssue(db.pool, propertyId, { title: "Vieille panne fictive", openedOn: "2026-11-01" }, "owner", today);
    await createIssue(db.pool, propertyId, { title: "Panne fictive récente", openedOn: "2027-03-01" }, "owner", today);
    expect((await listIssues(db.pool, propertyId)).map((i) => i.title)).toEqual([
      "Panne fictive récente",
      "Vieille panne fictive",
      "Chaudière fictive entretenue",
    ]);
    // Noté déjà réglé : pas de tâche à faire.
    expect((await getIssue(db.pool, done))!.taskId).toBeNull();

    await expect(
      createIssue(
        db.pool,
        propertyId,
        { title: "Dates fictives", status: "regle", openedOn: "2027-03-10", resolvedOn: "2027-03-01" },
        "owner",
        today,
      ),
    ).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(updateIssue(db.pool, done, { openedOn: "2027-02-01" }, "owner", today)).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(
      createIssue(db.pool, propertyId, { title: "Contact fictif", contactId: propertyId }, "owner", today),
    ).rejects.toMatchObject({
      code: "INVALID_INPUT",
    });
    await expect(
      createIssue(db.pool, "00000000-0000-4000-8000-000000000000", { title: "Sans bien" }, "owner", today),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("garde les photos et documents reliés ; retirer un problème annule sa tâche et laisse ses documents", async () => {
    const propertyId = await createProperty(db.pool, { name: "Studio à sinistre fictif", kind: "studio", stage: "actif" }, "owner");
    const issueId = await createIssue(db.pool, propertyId, { title: "Dégât des eaux fictif", kind: "sinistre" }, "owner", today);
    const photo = await storeInVault(
      db.pool,
      keyring,
      { title: "Photo fictive du plafond", category: "autre" },
      { name: "plafond.pdf", bytes: Buffer.from("%PDF-1.4\n% photo fictive\n") },
      "owner",
    );
    await linkItems(db.pool, { fromItemId: photo, toItemId: issueId, relation: "attached_to" }, "owner");
    expect((await issueDocuments(db.pool, issueId)).map((d) => [d.title, d.category, d.mimeType])).toEqual([
      ["Photo fictive du plafond", "autre", "application/pdf"],
    ]);

    const taskId = (await getIssue(db.pool, issueId))!.taskId!;
    await removeIssue(db.pool, issueId, "owner", today);
    expect(await getIssue(db.pool, issueId)).toBeNull();
    expect(await listIssues(db.pool, propertyId)).toEqual([]);
    expect((await getTask(db.pool, taskId, today))!.status).toBe("cancelled");
    expect((await getItem(db.pool, photo))!.archived_at).toBeNull();
    await expect(removeIssue(db.pool, issueId, "owner", today)).rejects.toMatchObject({ code: "NOT_FOUND" });

    // Un bien retiré emporte ses problèmes hors des écrans.
    const other = await createIssue(db.pool, propertyId, { title: "Autre problème fictif" }, "owner", today);
    await removeProperty(db.pool, propertyId, "owner");
    expect(await getIssue(db.pool, other)).toBeNull();
  });

  it("passe par les actions de Finances", async () => {
    const { id: propertyId } = await runAction(db.pool, { kind: "owner" }, "finances.property.create", {
      name: "Bien à problème par action fictif",
    });
    const { id } = await runAction(db.pool, { kind: "owner" }, "finances.property_issue.create", {
      propertyId,
      title: "Problème par action fictif",
    });
    await runAction(db.pool, { kind: "owner" }, "finances.property_issue.update", {
      id,
      patch: { status: "regle", cost: 50, payer: "moi" },
    });
    expect(await getIssue(db.pool, id)).toMatchObject({ status: "regle", costCents: 50_00, payer: "moi", taskClosed: true });
    await runAction(db.pool, { kind: "owner" }, "finances.property_issue.remove", { id });
    expect(await getIssue(db.pool, id)).toBeNull();
  });
});

describe("liens avec le reste", () => {
  it("montre les documents reliés au bien et propose les autres", async () => {
    const propertyId = await createProperty(db.pool, { name: "Bien à documents fictif" }, "owner");
    const contract = await storeInVault(
      db.pool,
      keyring,
      { title: "Bail fictif signé", category: "contrat" },
      { name: "bail.pdf", bytes: Buffer.from("%PDF-1.4\n% bail fictif\n") },
      "owner",
    );
    expect((await propertyDocumentCandidates(db.pool)).map((d) => d.id)).toContain(contract);
    await linkItems(db.pool, { fromItemId: contract, toItemId: propertyId, relation: "attached_to" }, "owner");
    expect((await propertyDocuments(db.pool, propertyId)).map((d) => [d.title, d.category])).toEqual([["Bail fictif signé", "contrat"]]);
  });
});

describe("repères par région (ADR 0072)", () => {
  it("garde le PEB et le revenu cadastral de la fiche, la signature et le loyer de base du bail, puis note une indexation", async () => {
    const propertyId = await createProperty(
      db.pool,
      {
        name: "Appartement à indexer fictif",
        stage: "actif",
        region: "bruxelles",
        pebClass: "C",
        pebValidUntil: "2034-05-01",
        cadastralIncome: 1234.5,
      },
      "owner",
    );
    expect(await getProperty(db.pool, propertyId)).toMatchObject({
      pebClass: "C",
      pebValidUntil: "2034-05-01",
      cadastralIncomeCents: 1_234_50,
    });
    await updateProperty(db.pool, propertyId, { pebClass: null }, "owner");
    expect(await getProperty(db.pool, propertyId)).toMatchObject({
      pebClass: null,
      pebValidUntil: "2034-05-01",
      cadastralIncomeCents: 1_234_50,
      region: "bruxelles",
    });
    await expect(updateProperty(db.pool, propertyId, { pebClass: "Z" as never }, "owner")).rejects.toThrow();

    const leaseId = await createLease(
      db.pool,
      propertyId,
      { counterpartName: "Locataire à indexer", signedOn: "2024-03-10", startsOn: "2024-04-01", rent: 900, registeredOn: "2024-04-15" },
      "owner",
    );
    expect((await listLeases(db.pool, propertyId))[0]).toMatchObject({
      signedOn: "2024-03-10",
      baseRentCents: null,
      baseIndex: null,
      lastIndexedOn: null,
      rentCents: 900_00,
    });

    // Ce que le calculateur envoie : nouveau loyer, loyer de base du contrat, indice de départ, anniversaire indexé.
    await updateLease(db.pool, leaseId, { rent: 990, baseRent: 900, baseIndex: 110.25, lastIndexedOn: "2026-04-01" }, "owner");
    expect((await listLeases(db.pool, propertyId))[0]).toMatchObject({
      rentCents: 990_00,
      baseRentCents: 900_00,
      baseIndex: 110.25,
      lastIndexedOn: "2026-04-01",
      signedOn: "2024-03-10",
      registeredOn: "2024-04-15",
      startsOn: "2024-04-01",
    });
    // Une autre modification ne touche pas à ces champs.
    await updateLease(db.pool, leaseId, { noticeMonths: 3 }, "owner");
    expect((await listLeases(db.pool, propertyId))[0]).toMatchObject({
      baseRentCents: 900_00,
      baseIndex: 110.25,
      lastIndexedOn: "2026-04-01",
    });
    await expect(updateLease(db.pool, leaseId, { baseIndex: 0 }, "owner")).rejects.toThrow();
  });
});

describe("montants réels (ADR 0071)", () => {
  let n = 0;
  /** Une transaction fictive, comme lue d'Actual. */
  async function transaction(title: string, bookedOn: string, cents: number): Promise<string> {
    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, context_id, config) VALUES ('actual-biens', 'actual-budget', 'Perso (exemple)', true, 'perso', '{}')
       ON CONFLICT (id) DO NOTHING`,
    );
    const remoteId = `bien-${++n}`;
    const item = await createItem(
      db.pool,
      { kind: "transaction", title, source: "actual-biens", externalId: remoteId },
      "connector:actual-biens",
    );
    await db.pool.query(
      `INSERT INTO finance_transactions (item_id, connector_id, remote_id, account_remote_id, booked_on, amount_cents, payee, fingerprint)
       VALUES ($1, 'actual-biens', $2, 'compte-courant', $3, $4, $5, $2)`,
      [item.id, remoteId, bookedOn, cents, title],
    );
    return item.id;
  }

  it("réunit transactions reliées, transactions d'un problème, règles et saisies, une fois chacune", async () => {
    const propertyId = await createProperty(db.pool, { name: "Appartement suivi fictif", stage: "actif" }, "owner");
    const other = await createProperty(db.pool, { name: "Autre bien suivi fictif", stage: "actif" }, "owner");
    await createLease(
      db.pool,
      propertyId,
      { counterpartName: "Élodie Exemple", startsOn: "2026-01-01", rent: 900, paymentDay: 5 },
      "owner",
    );

    const january = await transaction("Virement Élodie Exemple loyer", "2027-01-04", 950_00);
    const february = await transaction("VIREMENT ELODIE EXEMPLE", "2027-02-05", 950_00);
    const insurance = await transaction("Assurance habitation fictive", "2027-02-10", -240_00);
    const plumber = await transaction("Plomberie fictive SRL", "2027-02-18", -180_50);
    await transaction("Supermarché fictif", "2027-02-19", -64_20);

    // Une transaction reliée à la main ; une règle sans accents ni majuscules ; la facture reliée à un problème.
    await linkItems(db.pool, { fromItemId: insurance, toItemId: propertyId, relation: "part_of" }, "owner");
    const ruleId = await createRule(db.pool, propertyId, { pattern: "Élodie EXEMPLE", direction: "in" }, "owner");
    expect(await listRules(db.pool, propertyId)).toEqual([{ id: ruleId, propertyId, pattern: "elodie exemple", direction: "in" }]);
    await expect(createRule(db.pool, propertyId, { pattern: "elodie exemple", direction: "in" }, "owner")).rejects.toMatchObject({
      code: "CONFLICT",
    });
    await expect(createRule(db.pool, propertyId, { pattern: "ab" }, "owner")).rejects.toThrow();
    const issueId = await createIssue(db.pool, propertyId, { title: "Fuite fictive suivie", openedOn: "2027-02-15" }, "owner", today);
    await linkItems(db.pool, { fromItemId: plumber, toItemId: issueId, relation: "paid_by" }, "owner");
    // Janvier est aussi relié à la main : il ne compte qu'une fois, comme transaction reliée.
    await linkItems(db.pool, { fromItemId: propertyId, toItemId: january, relation: "related" }, "owner");
    const cash = await createMovement(
      db.pool,
      propertyId,
      { bookedOn: "2027-03-02", amount: 40, direction: "out", label: "Ampoules fictives" },
      "owner",
    );

    const movements = await listMovements(db.pool, "2027-01-01", today, propertyId);
    expect(movements.map((m) => [m.date, m.source, m.amountCents, m.id])).toEqual([
      ["2027-03-02", "manual", -40_00, cash],
      ["2027-02-18", "issue", -180_50, plumber],
      ["2027-02-10", "link", -240_00, insurance],
      ["2027-02-05", "rule", 950_00, february],
      ["2027-01-04", "link", 950_00, january],
    ]);
    expect(ledgerTotals(movements, "2027-01-01", today)).toEqual({
      receivedCents: 1_900_00,
      paidCents: 460_50,
      netCents: 1_439_50,
      count: 5,
    });
    // Rien pour l'autre bien ; la lecture de tous les biens les sépare.
    expect(await listMovements(db.pool, "2027-01-01", today, other)).toEqual([]);
    expect((await listMovements(db.pool, "2027-01-01", today)).filter((m) => m.propertyId === propertyId)).toHaveLength(5);

    // Le loyer de mars (dû le 5) ne se voit pas ; une fois saisi, plus rien à signaler.
    const leases = await listLeases(db.pool, propertyId);
    expect(missingRents(leases, movements, today).map((m) => m.month)).toEqual(["2027-03"]);
    const march = await createMovement(
      db.pool,
      propertyId,
      { bookedOn: "2027-03-06", amount: 900, direction: "in", label: "Loyer de mars en liquide" },
      "owner",
    );
    expect(missingRents(leases, await listMovements(db.pool, "2027-01-01", today, propertyId), today)).toEqual([]);

    // Les transactions déjà comptées ne sont plus proposées ; les autres le sont.
    const candidates = (await transactionCandidates(db.pool, propertyId, today)).map((c) => c.label);
    expect(candidates).toContain("Supermarché fictif");
    expect(candidates).not.toContain("Assurance habitation fictive");
    expect(candidates).not.toContain("VIREMENT ELODIE EXEMPLE");

    // Retirer la règle défait son effet, sans toucher aux transactions ; retirer une saisie la supprime.
    await removeRule(db.pool, ruleId, "owner");
    await removeMovement(db.pool, march, "owner");
    expect((await listMovements(db.pool, "2027-01-01", today, propertyId)).map((m) => m.id)).toEqual([cash, plumber, insurance, january]);
    await expect(removeRule(db.pool, ruleId, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(removeMovement(db.pool, march, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(
      createMovement(
        db.pool,
        "00000000-0000-4000-8000-000000000000",
        { bookedOn: today, amount: 1, direction: "in", label: "Sans bien" },
        "owner",
      ),
    ).rejects.toMatchObject({ code: "NOT_FOUND" });

    const events = await listEvents(db.pool, { type: "finance.property_changed", itemId: propertyId });
    const parts = events.map((e) => `${(e.payload as { part: string }).part}:${(e.payload as { action: string }).action}`);
    expect(parts).toEqual(expect.arrayContaining(["movement:created", "movement:removed", "rule:created", "rule:removed"]));
    expect(JSON.stringify(events.map((e) => e.payload))).not.toMatch(/elodie|Ampoules|900/i);
  });

  it("passe par les actions de Finances", async () => {
    const { id: propertyId } = await runAction(db.pool, { kind: "owner" }, "finances.property.create", {
      name: "Bien suivi par action fictif",
    });
    const { id } = await runAction(db.pool, { kind: "owner" }, "finances.property_movement.create", {
      propertyId,
      bookedOn: "2027-03-01",
      amount: 12.5,
      direction: "in",
      label: "Mouvement par action fictif",
    });
    const { id: ruleId } = await runAction(db.pool, { kind: "owner" }, "finances.property_rule.create", {
      propertyId,
      pattern: "texte fictif",
    });
    expect((await listMovements(db.pool, "2027-01-01", today, propertyId)).map((m) => m.amountCents)).toEqual([12_50]);
    await runAction(db.pool, { kind: "owner" }, "finances.property_rule.remove", { id: ruleId });
    await runAction(db.pool, { kind: "owner" }, "finances.property_movement.remove", { id });
    expect(await listMovements(db.pool, "2027-01-01", today, propertyId)).toEqual([]);
    expect(await listRules(db.pool, propertyId)).toEqual([]);
  });
});

describe("fusion de deux fiches des Contacts", () => {
  it("le locataire d'un bail et l'artisan d'un problème suivent la fiche gardée, et reviennent si la fusion est annulée", async () => {
    const propertyId = await createProperty(db.pool, { name: "Bien à doublon fictif", stage: "actif" }, "owner");
    const keep = await createPerson(db.pool, { givenName: "Dominique", familyName: "Gardé", inICloud: false }, "owner");
    const drop = await createPerson(db.pool, { givenName: "Dominique", familyName: "Doublon", inICloud: false }, "owner");
    const leaseId = await createLease(db.pool, propertyId, { counterpartId: drop.id, startsOn: "2026-01-01", rent: 500 }, "owner");
    const issueId = await createIssue(db.pool, propertyId, { title: "Problème à doublon fictif", contactId: drop.id }, "owner", today);

    const { mergeId } = await mergePeople(db.pool, { keepId: keep.id, dropId: drop.id }, "owner");
    expect((await listLeases(db.pool, propertyId)).find((l) => l.id === leaseId)).toMatchObject({
      counterpartId: keep.id,
      counterpartName: "Dominique Gardé",
    });
    expect(await getIssue(db.pool, issueId)).toMatchObject({ contactId: keep.id, contactName: "Dominique Gardé" });
    // Les liens « Concerne » suivent aussi : la fiche gardée montre le bien et le problème.
    expect((await listLinks(db.pool, keep.id)).map((l) => l.item.title).sort()).toEqual([
      "Bien à doublon fictif",
      "Problème à doublon fictif",
    ]);

    await undoMerge(db.pool, mergeId, "owner");
    expect((await listLeases(db.pool, propertyId)).find((l) => l.id === leaseId)).toMatchObject({ counterpartId: drop.id });
    expect(await getIssue(db.pool, issueId)).toMatchObject({ contactId: drop.id });
  });
});

describe("retrait et actions", () => {
  it("retire un bien : il sort des listes avec ses baux et ses charges, l'audit ne garde ni nom ni adresse", async () => {
    const id = await createProperty(db.pool, { name: "Bien à retirer fictif", street: "Rue de l'Exemple 1", stage: "actif" }, "owner");
    const leaseId = await createLease(db.pool, id, { counterpartName: "Locataire à retirer", startsOn: "2026-01-01", rent: 500 }, "owner");
    const chargeId = await createCharge(db.pool, id, { label: "Charge à retirer", amount: 10 }, "owner");
    await removeProperty(db.pool, id, "owner");
    expect(await getProperty(db.pool, id)).toBeNull();
    expect((await propertyBook(db.pool, today)).some((e) => e.property.id === id)).toBe(false);
    expect((await listLeases(db.pool)).some((l) => l.id === leaseId)).toBe(false);
    expect((await listCharges(db.pool)).some((c) => c.id === chargeId)).toBe(false);
    await expect(updateLease(db.pool, leaseId, { rent: 1 }, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    await expect(removeProperty(db.pool, id, "owner")).rejects.toMatchObject({ code: "NOT_FOUND" });
    const entry = (await listAudit(db.pool, { limit: 50 })).find((e) => e.action === "finances.property_removed")!;
    expect(entry.target).toBe(id);
    expect(JSON.stringify(entry.details)).not.toMatch(/retirer|Exemple/);
  });

  it("passe par les actions de Finances", async () => {
    const { id } = await runAction(db.pool, { kind: "owner" }, "finances.property.create", {
      name: "Bien par action fictif",
      role: "tenant",
      stage: "actif",
    });
    await runAction(db.pool, { kind: "owner" }, "finances.property.update", { id, patch: { usedByMe: true } });
    const { id: leaseId } = await runAction(db.pool, { kind: "owner" }, "finances.lease.create", {
      propertyId: id,
      counterpartName: "Bailleur fictif",
      startsOn: "2026-06-01",
      rent: 700,
      charges: 60,
    });
    const { id: chargeId } = await runAction(db.pool, { kind: "owner" }, "finances.property_charge.create", {
      propertyId: id,
      label: "Électricité",
      category: "energie",
      amount: 55,
      period: "mois",
    });
    await runAction(db.pool, { kind: "owner" }, "finances.lease.update", { id: leaseId, patch: { noticeMonths: 3 } });
    await runAction(db.pool, { kind: "owner" }, "finances.property_charge.update", { id: chargeId, patch: { amount: 60 } });

    const entry = (await propertyBook(db.pool, today)).find((e) => e.property.id === id)!;
    expect(entry.property).toMatchObject({ role: "tenant", usedByMe: true });
    expect(entry.leases[0]).toMatchObject({ noticeMonths: 3, counterpartName: "Bailleur fictif" });
    // Locataire : 12 × (700 + 60) de bail, plus 12 × 60 d'électricité.
    expect(entry.figures).toMatchObject({ netCents: -(9_120_00 + 720_00), netYieldPct: null });

    await runAction(db.pool, { kind: "owner" }, "finances.property_charge.remove", { id: chargeId });
    await runAction(db.pool, { kind: "owner" }, "finances.lease.remove", { id: leaseId });
    await runAction(db.pool, { kind: "owner" }, "finances.property.remove", { id });
    expect(await getProperty(db.pool, id)).toBeNull();
  });
});

describe("rappels sur Aujourd'hui (ADR 0073)", () => {
  it("fait remonter les constats d'un bien en cours, les plus pressants d'abord, sans montant", async () => {
    // Une base à part : les autres tests ont laissé des biens dont les constats dépendent de leurs dates.
    const clean = await createTestDatabase("biens_rappels");
    try {
      expect(await propertyFacts(clean.pool, today)).toEqual([]);
      const project = await createProperty(clean.pool, { name: "Projet sans rappel fictif" }, "owner");
      await createLease(
        clean.pool,
        project,
        { counterpartName: "Personne", startsOn: "2020-01-01", endsOn: "2021-01-01", rent: 1 },
        "owner",
      );
      expect(await propertyFacts(clean.pool, today)).toEqual([]);

      const id = await createProperty(
        clean.pool,
        { name: "Appartement à rappels fictif", stage: "actif", region: "bruxelles", pebClass: "C", pebValidUntil: "2027-04-01" },
        "owner",
      );
      // Bail signé le 10 janvier, pas enregistré ; loyer payable le 5 ; un loyer saisi en février rend le bien « suivi ».
      await createLease(
        clean.pool,
        id,
        {
          counterpartName: "Locataire à rappels",
          signedOn: "2027-01-10",
          startsOn: "2027-02-01",
          endsOn: "2027-07-31",
          rent: 800,
          paymentDay: 5,
        },
        "owner",
      );
      await createMovement(
        clean.pool,
        id,
        { bookedOn: "2027-02-04", amount: 800, direction: "in", label: "Loyer de février fictif" },
        "owner",
      );
      await createIssue(clean.pool, id, { title: "Problème à rappeler fictif" }, "owner", today);

      const facts = await propertyFacts(clean.pool, today);
      expect(facts.map((f) => [f.text, f.href.replace(id, ":id"), f.tone ?? null])).toEqual([
        ["Appartement à rappels fictif : loyer de mars 2027 pas vu en entier", "/finances/biens/:id#reel", "warning"],
        ["Appartement à rappels fictif : le bail arrive à son terme le 31 juillet 2027", "/finances/biens/:id#baux", "warning"],
        [
          "Appartement à rappels fictif : bail signé le 10 janvier 2027 : l'enregistrement était à faire avant le 10 mars 2027",
          "/finances/biens/:id#baux",
          "warning",
        ],
        ["Appartement à rappels fictif : 1 problème à régler", "/finances/biens/:id#problemes", null],
        ["Appartement à rappels fictif : certificat PEB valable jusqu'au 1 avril 2027", "/finances/biens/:id#fiche", null],
      ]);
      expect(JSON.stringify(facts)).not.toMatch(/800|Locataire à rappels|Problème à rappeler/);
      expect(await propertyFacts(clean.pool, today, 2)).toHaveLength(2);
    } finally {
      await clean.drop();
    }
  });
});
