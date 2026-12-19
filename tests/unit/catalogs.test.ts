import { describe, expect, it } from "vitest";
import { EVENT_LABELS, EVENT_SCHEMAS, isEventType } from "@/lib/events/catalog";
import { AUDIT_ACTIONS, actorSchema } from "@/lib/audit/audit";
import { ITEM_KINDS, isItemKind, kindLabel } from "@/lib/items/kinds";
import { RELATIONS, isRelation, normalizeLink, relationLabel } from "@/lib/items/relations";
import { MODULES, findModule, isAvailable } from "@/lib/modules/registry";
import { resolveModules } from "@/lib/modules/settings";
import { CONNECTOR_CATALOG, CONNECTOR_DEFINITIONS } from "@/connectors/registry";

/**
 * Catalogues du socle : types d'éléments, relations, événements, actions
 * d'audit, modules et connecteurs. Ces listes sont la documentation vivante
 * de SYLAS ; les tests vérifient qu'elles restent cohérentes entre elles.
 */
const NAME = /^[a-z_]+(\.[a-z_]+)+$/; // même règle que les CHECK de la migration 0004

describe("types d'éléments et relations", () => {
  it("connaît les types et leurs libellés", () => {
    expect(isItemKind("task")).toBe(true);
    expect(isItemKind("toString")).toBe(false);
    expect(kindLabel("event")).toBe("Événement");
    expect(kindLabel("inconnu")).toBe("inconnu");
    for (const kind of Object.keys(ITEM_KINDS)) expect(kind).toMatch(/^[a-z][a-z_]*$/);
  });

  it("range un lien symétrique toujours dans le même ordre (pas de doublon A–B / B–A)", () => {
    const a = "00000000-0000-4000-8000-00000000000a";
    const b = "00000000-0000-4000-8000-00000000000b";
    expect(normalizeLink(b, a, "related")).toEqual({ from: a, to: b });
    expect(normalizeLink(a, b, "related")).toEqual({ from: a, to: b });
    // Une relation orientée garde son sens.
    expect(normalizeLink(b, a, "prepares")).toEqual({ from: b, to: a });
  });

  it("lit un lien depuis chaque bout", () => {
    expect(relationLabel("prepares", true)).toBe("Prépare");
    expect(relationLabel("prepares", false)).toBe("Préparé par");
    expect(relationLabel("related", false)).toBe("Lié à");
    expect(isRelation("constructor")).toBe(false);
    for (const [id, r] of Object.entries(RELATIONS)) {
      expect(id).toMatch(/^[a-z][a-z_]*$/);
      if (r.symmetric) expect(r.label).toBe(r.inverse);
    }
  });
});

describe("journal d'événements et audit", () => {
  it("nomme chaque événement domaine.verbe et lui donne un libellé", () => {
    for (const type of Object.keys(EVENT_SCHEMAS)) {
      expect(type).toMatch(NAME);
      expect(isEventType(type)).toBe(true);
      expect(EVENT_LABELS[type as keyof typeof EVENT_LABELS]).toBeTruthy();
    }
    expect(isEventType("item.deleted")).toBe(false);
  });

  it("refuse une charge utile mal formée", () => {
    expect(() => EVENT_SCHEMAS["link.created"].parse({ linkId: "1" })).toThrow();
    expect(() => EVENT_SCHEMAS["system.check_changed"].parse({ check: "disk", from: "ok", to: "bleu", message: "" })).toThrow();
  });

  it("ne met aucun titre dans les événements (le journal est conservé pour toujours)", () => {
    const parsed = EVENT_SCHEMAS["item.created"].parse({ kind: "task", source: "sylas", title: "Secret" });
    expect(parsed).toEqual({ kind: "task", source: "sylas" });
  });

  it("nomme les actions d'audit et contrôle les auteurs", () => {
    for (const action of AUDIT_ACTIONS) expect(action).toMatch(NAME);
    expect(new Set(AUDIT_ACTIONS).size).toBe(AUDIT_ACTIONS.length);
    for (const actor of ["owner", "system", "worker", "ai", "connector:icloud-caldav", "automation:sante-systeme"]) {
      expect(actorSchema.safeParse(actor).success).toBe(true);
    }
    for (const actor of ["admin", "connector:", "connector:ICLOUD", "owner;drop"]) {
      expect(actorSchema.safeParse(actor).success).toBe(false);
    }
  });
});

describe("modules du plan directeur", () => {
  it("liste les 20 modules du plan directeur et Messages, du lot 0 au lot 9, sans doublon", () => {
    expect(MODULES).toHaveLength(21);
    expect(new Set(MODULES.map((m) => m.id)).size).toBe(21);
    expect(findModule("messages")).toMatchObject({ toggleable: true });
    for (const m of MODULES) {
      expect(m.id).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(m.lot).toBeGreaterThanOrEqual(0);
      expect(m.lot).toBeLessThanOrEqual(9);
    }
    expect(findModule("socle")).toMatchObject({ lot: 0, toggleable: false });
    // Chaque type d'élément appartient à un module connu.
    for (const kind of Object.values(ITEM_KINDS)) expect(findModule(kind.module), kind.module).toBeDefined();
  });

  it("résout l'interrupteur : socle toujours actif, les autres comme Alex les a réglés", () => {
    const resolved = resolveModules([
      { module_id: "socle", enabled: false },
      { module_id: "maison-streameo", enabled: true },
      { module_id: "agenda", enabled: false },
    ]);
    expect(resolved.find((m) => m.id === "socle")?.enabled).toBe(true);
    // Lot 9 en recette : la maison et Streameo existent, et le réglage d'Alex est suivi.
    expect(resolved.find((m) => m.id === "maison-streameo")?.enabled).toBe(true);
    expect(resolved.find((m) => m.id === "agenda")?.enabled).toBe(false);
    // Tous les lots du plan directeur sont livrés : plus aucun module « à venir ».
    expect(MODULES.filter((m) => m.status === "à venir").map((m) => m.id)).toEqual([]);
    // Lot 8 en recette : l'inventaire existe et est actif par défaut.
    expect(resolved.find((m) => m.id === "inventaire")?.enabled).toBe(true);
    // Lot 7 en recette : les notes et le Homestead existent et sont actifs par défaut.
    expect(resolved.find((m) => m.id === "notes")?.enabled).toBe(true);
    expect(resolved.find((m) => m.id === "homestead")?.enabled).toBe(true);
    // Lot 6 en recette : le Hall of Fame et les voyages existent et sont actifs par défaut.
    expect(resolved.find((m) => m.id === "hall-of-fame")?.enabled).toBe(true);
    expect(resolved.find((m) => m.id === "voyages")?.enabled).toBe(true);
    // Lot 5 en recette : le sport et le journal existent et sont actifs par défaut.
    expect(resolved.find((m) => m.id === "sport")?.enabled).toBe(true);
    expect(resolved.find((m) => m.id === "journal")?.enabled).toBe(true);
    // Lot 4 en recette : les finances existent et sont actives par défaut.
    expect(resolved.find((m) => m.id === "finances")?.enabled).toBe(true);
    // Lot 3 en recette : le CRM existe et est actif par défaut.
    expect(resolved.find((m) => m.id === "crm")?.enabled).toBe(true);
    // Lot 2 en recette : les mails existent et sont actifs par défaut.
    expect(resolved.find((m) => m.id === "mails")?.enabled).toBe(true);
    // Lot 1 en recette : l'agenda et les tâches existent et se coupent.
    expect(resolved.find((m) => m.id === "agenda")?.enabled).toBe(false);
    expect(resolved.find((m) => m.id === "taches")?.enabled).toBe(true);
  });

  it("respecte l'interrupteur d'un module livré", () => {
    const catalog = [{ ...findModule("agenda")!, status: "livré" as const }];
    expect(isAvailable(catalog[0]!)).toBe(true);
    expect(resolveModules([], catalog)[0]?.enabled).toBe(true);
    expect(resolveModules([{ module_id: "agenda", enabled: false }], catalog)[0]?.enabled).toBe(false);
  });
});

describe("connecteurs", () => {
  it("code les connecteurs des lots 1 à 6, tous présents au catalogue", () => {
    expect(CONNECTOR_DEFINITIONS.map((d) => d.kind)).toEqual([
      "icloud-caldav",
      "pcm-calendar",
      "gmail",
      "outlook-graph",
      "sylas-contract",
      "github",
      "icloud-carddav",
      "paperless",
      "actual-budget",
      "strava",
      "immich",
      "home-assistant",
      "google-caldav",
      "slack",
      "garmin",
    ]);
    for (const d of CONNECTOR_DEFINITIONS) expect(CONNECTOR_CATALOG.find((c) => c.kind === d.kind)?.lot).toBeLessThanOrEqual(20);
    // Streameo n'est pas un connecteur non plus : il envoie ses lectures avec un jeton de portée « streameo » (ADR 0035).
    expect(CONNECTOR_CATALOG.find((c) => c.kind === "streameo")?.inboundScope).toBe("streameo");
    // Apple Santé n'est pas un connecteur : Health Auto Export envoie avec un jeton de capture (ADR 0028).
    expect(CONNECTOR_CATALOG.find((c) => c.kind === "health-auto-export")?.inboundScope).toBe("sante");
    expect(CONNECTOR_DEFINITIONS.some((d) => d.kind === "health-auto-export")).toBe(false);
    // Écrivent vers leur source, toujours à la demande d'Alex : agenda et contacts iCloud (ADR 0014, 0023), boîtes mail (ADR 0018),
    // fichiers rangés dans Paperless (ADR 0025), catégories des transactions dans Actual (ADR 0026, 0027).
    expect(CONNECTOR_DEFINITIONS.filter((d) => d.push).map((d) => d.kind)).toEqual([
      "icloud-caldav",
      "gmail",
      "outlook-graph",
      "sylas-contract",
      "icloud-carddav",
      "paperless",
      "actual-budget",
      "google-caldav",
    ]);
    expect(new Set(CONNECTOR_CATALOG.map((c) => c.kind)).size).toBe(CONNECTOR_CATALOG.length);
    for (const c of CONNECTOR_CATALOG) {
      expect(c.kind).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(c.lot).toBeGreaterThanOrEqual(1);
    }
  });
});
