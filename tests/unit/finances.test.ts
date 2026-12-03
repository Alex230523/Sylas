import { describe, expect, it } from "vitest";
import { actualBaseUrl } from "@/connectors/actual/server";
import { actualConnectorId } from "@/connectors/finance-accounts";
import {
  addMonths,
  bankSyncSourceLabel,
  bankSyncStatusLabel,
  consentExpiry,
  formatCents,
  formatSignedCents,
  monthEnd,
  monthLabel,
  monthOf,
  needsCategory,
  parseEuros,
  transactionFingerprint,
  transactionTitle,
} from "@/domains/finances/format";
import type { ActualTransaction } from "@/domains/finances/remote";

/** Fonctions pures des finances (lot 4) : montants, mois, empreinte, consentements. */
const tx: ActualTransaction = {
  id: "t1",
  accountId: "a1",
  parentId: null,
  date: "2026-11-28",
  amount: -4250,
  payee: "Delhaize",
  importedPayee: "DELHAIZE IXELLES",
  notes: null,
  categoryId: null,
  transfer: false,
  startingBalance: false,
  cleared: true,
  reconciled: false,
};

describe("montants", () => {
  it("écrit les centimes en euros, avec un vrai signe moins", () => {
    const clean = (s: string) => s.replace(/\s/g, " ");
    expect(clean(formatCents(4250))).toBe("42,50 €");
    expect(clean(formatCents(-4250))).toBe("−42,50 €");
    expect(clean(formatCents(123456789))).toBe("1 234 567,89 €");
    expect(clean(formatSignedCents(120000))).toBe("+1 200,00 €");
    expect(clean(formatSignedCents(-1))).toBe("−0,01 €");
    expect(clean(formatCents("500"))).toBe("5,00 €");
  });

  it("lit un montant saisi à la belge", () => {
    expect(parseEuros("12,30")).toBe(1230);
    expect(parseEuros("12.3")).toBe(1230);
    expect(parseEuros(" 1 200 € ")).toBe(120000);
    expect(parseEuros("-5")).toBe(-500);
    expect(parseEuros("12,345")).toBeNull();
    expect(parseEuros("douze")).toBeNull();
  });
});

describe("mois", () => {
  it("calcule le mois, ses bornes et son nom", () => {
    expect(monthOf("2026-11-28")).toBe("2026-11-01");
    expect(addMonths("2026-11-01", 2)).toBe("2027-01-01");
    expect(addMonths("2026-01-01", -1)).toBe("2025-12-01");
    expect(monthEnd("2026-02-01")).toBe("2026-02-28");
    expect(monthEnd("2028-02-01")).toBe("2028-02-29");
    expect(monthEnd("2026-12-01")).toBe("2026-12-31");
    expect(monthLabel("2026-08-01")).toBe("août 2026");
  });
});

describe("transactions", () => {
  it("donne un titre lisible et une empreinte qui suit chaque champ lu", () => {
    expect(transactionTitle(tx)).toBe("Delhaize");
    expect(transactionTitle({ payee: null, importedPayee: "  VIR  SEPA ", notes: null })).toBe("VIR SEPA");
    expect(transactionTitle({ payee: null, importedPayee: null, notes: null })).toBe("Transaction");
    const base = transactionFingerprint(tx);
    expect(transactionFingerprint({ ...tx })).toBe(base);
    for (const change of [{ categoryId: "c" }, { amount: -4251 }, { notes: "x" }, { cleared: false }, { date: "2026-11-29" }]) {
      expect(transactionFingerprint({ ...tx, ...change })).not.toBe(base);
    }
  });

  it("ne propose de catégorie ni à un virement, ni à un solde d'ouverture, ni hors budget", () => {
    expect(needsCategory(tx, false)).toBe(true);
    expect(needsCategory({ ...tx, categoryId: "c" }, false)).toBe(false);
    expect(needsCategory({ ...tx, transfer: true }, false)).toBe(false);
    expect(needsCategory({ ...tx, startingBalance: true }, false)).toBe(false);
    expect(needsCategory(tx, true)).toBe(false);
  });
});

describe("banques et connecteurs", () => {
  it("calcule la fin d'un consentement et nomme les états d'Actual", () => {
    expect(consentExpiry("2026-11-01", 90)).toBe("2027-01-30");
    expect(consentExpiry("2026-12-31", 1)).toBe("2027-01-01");
    expect(bankSyncStatusLabel("reauth-required")).toBe("consentement à renouveler");
    expect(bankSyncStatusLabel("inconnu")).toBe("inconnu");
    expect(bankSyncStatusLabel(null)).toBe("—");
    expect(bankSyncSourceLabel("enablebanking")).toBe("Enable Banking");
    expect(bankSyncSourceLabel(null)).toBe("saisie ou fichiers");
  });

  it("nomme le connecteur d'un budget et refuse une adresse douteuse", () => {
    expect(actualConnectorId("6F1C0D2E-AB12-4C3D-8E9F-001122334455")).toBe("actual-6f1c0d2eab12");
    expect(actualBaseUrl("http://actual:5006/")).toBe("http://actual:5006");
    expect(() => actualBaseUrl("http://alex:secret@actual:5006")).toThrow(/sans identifiant/);
    expect(() => actualBaseUrl("file:///etc/passwd")).toThrow();
    expect(() => actualBaseUrl("pas une adresse")).toThrow();
  });
});
