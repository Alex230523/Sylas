import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createItem } from "@/lib/items/items";
import { searchDirectory } from "@/domains/crm/directory";
import { cityOf, contactsForDestinations, contactsMap, knownCities, topCities } from "@/domains/crm/geography";
import { destinationPlace } from "@/domains/travel/countries";
import { createPerson, getPerson, readStoredAddresses, updatePerson } from "@/domains/crm/people";
import { parseVCard, type PostalAddress } from "@/domains/crm/vcard";
import { createTestDatabase, type TestDatabase } from "../support/database";

/**
 * Communication V7, étape 09A (C9) sur des données fictives : adresses dans la fiche et la vCard, rattrapage des
 * fiches déjà relevées, carte générale (une personne comptée une fois par secteur, adresses sans lieu à part, filtre
 * personnel / professionnel), villes placées seulement si SYLAS les connaît, contacts d'une destination de voyage.
 */
let db: TestDatabase;
const owner = "owner" as const;
const addr = (label: string, city: string | null, country: string | null, street: string | null = "Rue Fictive 1"): PostalAddress => ({
  label,
  street,
  postalCode: city ? "1000" : null,
  city,
  region: null,
  country,
  countryCode: null,
});

beforeAll(async () => {
  db = await createTestDatabase("geographie");
});
afterAll(async () => {
  await db?.drop();
});

describe("Adresses de la fiche", () => {
  it("se créent, se modifient, partent dans la vCard d'une fiche iCloud ; la ville remonte dans l'annuaire", async () => {
    const local = await createPerson(
      db.pool,
      { givenName: "Jeanne", familyName: "Locale", addresses: [addr("perso", "Bruxelles", "Belgique")], inICloud: false },
      owner,
    );
    expect(local.addresses).toEqual([{ ...addr("perso", "Bruxelles", "Belgique") }]);
    await expect(
      createPerson(db.pool, { givenName: "X", addresses: [addr("perso", null, "Belgique", null)], inICloud: false }, owner),
    ).rejects.toThrow();

    await db.pool.query(
      `INSERT INTO connectors (id, kind, label, enabled, config) VALUES ('contacts-g', 'icloud-carddav', 'Contacts fictifs', true, '{}')`,
    );
    await db.pool.query(
      `INSERT INTO crm_address_books (connector_id, remote_url, display_name, is_default) VALUES ('contacts-g', 'https://contacts.example.test/g/', 'Carnet', true)`,
    );
    const icloud = await createPerson(
      db.pool,
      { givenName: "Léa", familyName: "Nuage", addresses: [addr("travail", "Namur", "Belgique")], inICloud: true },
      owner,
    );
    const vcard = async () =>
      (await db.pool.query<{ vcard: string }>(`SELECT vcard FROM crm_people WHERE item_id = $1`, [icloud.id])).rows[0]!.vcard;
    expect(parseVCard(await vcard()).addresses).toEqual([addr("travail", "Namur", "Belgique")]);
    await updatePerson(db.pool, icloud.id, { addresses: [addr("travail", "Liège", "Belgique")] }, owner);
    expect((await getPerson(db.pool, icloud.id))!.addresses[0]!.city).toBe("Liège");
    expect(parseVCard(await vcard()).addresses[0]!.city).toBe("Liège");
    const outbox = await db.pool.query<{ vcard: string }>(
      `SELECT vcard FROM crm_contact_outbox WHERE person_item_id = $1 ORDER BY id DESC LIMIT 1`,
      [icloud.id],
    );
    expect(outbox.rows[0]!.vcard).toContain("Liège");

    const entry = (await searchDirectory(db.pool, { q: "Jeanne Locale", limit: 1 })).people[0]!;
    expect(entry.city).toBe("Bruxelles");
  });

  it("une fiche relevée avant les adresses les reçoit de sa vCard gardée, sans rien envoyer à iCloud", async () => {
    const lea = (await searchDirectory(db.pool, { q: "Léa Nuage", limit: 1 })).people[0]!;
    await db.pool.query(`UPDATE crm_people SET addresses = '[]', addresses_read = false WHERE item_id = $1`, [lea.id]);
    const before = (await db.pool.query(`SELECT count(*)::int AS n FROM crm_contact_outbox`)).rows[0].n;
    expect(await readStoredAddresses(db.pool)).toBe(1);
    expect((await getPerson(db.pool, lea.id))!.addresses.map((a) => a.city)).toEqual(["Liège"]);
    expect(await readStoredAddresses(db.pool)).toBe(0);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM crm_contact_outbox`)).rows[0].n).toBe(before);
  });
});

describe("Carte générale", () => {
  it("par pays puis ville, une personne une fois par secteur ; sans lieu à part ; filtre ; position seulement pour une ville connue", async () => {
    await createPerson(
      db.pool,
      {
        givenName: "Max",
        familyName: "Double",
        addresses: [addr("perso", "Bruxelles", "Belgique"), addr("travail", "Bruxelles", "Belgique", "Avenue Fictive 2")],
        inICloud: false,
      },
      owner,
    );
    await createPerson(
      db.pool,
      { givenName: "Ana", familyName: "Lisboa", addresses: [addr("perso", "Lisbonne", "Portugal")], inICloud: false },
      owner,
    );
    await createPerson(
      db.pool,
      { givenName: "Sans", familyName: "Lieu", addresses: [addr("perso", null, null, "Rue sans ville 3")], inICloud: false },
      owner,
    );
    // Une ville connue de SYLAS (lieu de Voyages avec coordonnées).
    const place = await createItem(db.pool, { kind: "place", title: "Bruxelles" }, owner);
    await db.pool.query(
      `INSERT INTO places (item_id, kind, city, country_code, latitude, longitude) VALUES ($1, 'city', 'Bruxelles', 'BE', 50.85, 4.35)`,
      [place.id],
    );
    expect((await knownCities(db.pool)).get("bruxelles|BE")).toMatchObject({ latitude: 50.85 });

    const all = await contactsMap(db.pool, "tout");
    const belgium = all.countries.find((c) => c.code === "BE")!;
    const brussels = belgium.cities.find((c) => c.name === "Bruxelles")!;
    expect(brussels.people.map((p) => [p.name, p.kinds])).toEqual([
      ["Jeanne Locale", ["perso"]],
      ["Max Double", ["perso", "travail"]],
    ]);
    expect(brussels.position).toEqual({ latitude: 50.85, longitude: 4.35 });
    expect(belgium.count).toBe(3); // Jeanne, Max (une fois), Léa (Liège)
    expect(all.countries.find((c) => c.code === "PT")!.cities[0]!.position).toBeNull();
    expect(all.unplaced.map((p) => p.name)).toEqual(["Sans Lieu"]);
    expect(all.total).toBe(5);

    // « Ma carte », vue Lieux : une ville retrouvée par sa clé, les villes les plus peuplées, le lien Google Maps.
    expect(cityOf(all, brussels.key)).toMatchObject({ name: "Bruxelles", country: "Belgique" });
    expect(cityOf(all, "BE|ville-inconnue")).toBeNull();
    expect(cityOf(all, "'; DROP TABLE items; --")).toBeNull();
    expect(topCities(all)[0]).toMatchObject({ name: "Bruxelles", country: "Belgique" });
    expect(topCities(all, 1)).toHaveLength(1);
    // La ville et le pays seulement : ni rue, ni nom de personne.
    expect(brussels.mapsUrl).toBe("https://www.google.com/maps/search/?api=1&query=Bruxelles%2C%20Belgique");
    expect(destinationPlace("Lisbonne, Portugal")).toEqual({ city: "Lisbonne", countryCode: "PT" });
    expect(destinationPlace("Portugal")).toEqual({ city: null, countryCode: "PT" });
    expect(destinationPlace("Zorgand")).toEqual({ city: "Zorgand", countryCode: null });

    const work = await contactsMap(db.pool, "travail");
    expect(work.countries.flatMap((c) => c.cities.flatMap((city) => city.people.map((p) => p.name))).sort()).toEqual([
      "Léa Nuage",
      "Max Double",
    ]);
  });

  it("contacts d'une destination : même ville d'abord, puis même pays ; aucune autre ville", async () => {
    const found = await contactsForDestinations(db.pool, [{ city: "Bruxelles", countryCode: "BE" }]);
    expect(found.map((f) => [f.name, f.strength])).toEqual([
      ["Jeanne Locale", "ville"],
      ["Max Double", "ville"],
      ["Léa Nuage", "pays"],
    ]);
    expect(found[0]!.reason).toBe("Adresse personnelle à Bruxelles (Belgique)");
    expect(found[2]!.reason).toBe("Adresse professionnelle à Liège (Belgique) : même pays, autre ville");
    expect((await contactsForDestinations(db.pool, [{ city: "Lisbonne", countryCode: null }])).map((f) => f.name)).toEqual(["Ana Lisboa"]);
    expect(await contactsForDestinations(db.pool, [{ city: "Tokyo", countryCode: "JP" }])).toEqual([]);
    expect(await contactsForDestinations(db.pool, [{ city: null, countryCode: null }])).toEqual([]);
  });
});
