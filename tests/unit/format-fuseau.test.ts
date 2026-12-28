import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { formatDayTime, formatLongDateTime, formatShortDay, formatTime, fromDateTimeInput, toDateTimeInput } from "@/components/format";
import { emptyState, offlineView, queueEventCreate, withSnapshot } from "@/domains/offline/queue";

/**
 * Une heure affichée ou saisie est toujours celle de Bruxelles, quel que soit le fuseau de l'appareil ou du
 * serveur (audit du 27/12/2026, B2 et B3) : sept écrans prenaient l'heure de l'appareil, quatre requêtes le jour
 * de l'horloge de la base.
 */
const ORIGINAL_TZ = process.env.TZ;
afterEach(() => {
  if (ORIGINAL_TZ === undefined) delete process.env.TZ;
  else process.env.TZ = ORIGINAL_TZ;
});

/** Un appareil à Tokyo, à New York, en UTC : le résultat ne doit jamais changer. */
const DEVICE_ZONES = ["Asia/Tokyo", "America/New_York", "UTC", "Europe/Brussels"];

describe("heures affichées : Bruxelles, pas l'appareil", () => {
  it.each(DEVICE_ZONES)("formate au fuseau de Bruxelles sur un appareil réglé sur %s", (zone) => {
    process.env.TZ = zone;
    const winter = new Date("2026-12-20T13:05:00Z");
    const summer = "2026-07-01T22:30:00Z";
    expect(formatTime(winter)).toBe("14:05");
    expect(formatTime(summer)).toBe("00:30");
    expect(formatDayTime(winter)).toMatch(/^dim\. 20 déc\.,? 14:05$/);
    expect(formatLongDateTime(summer)).toMatch(/^2 juillet (à )?00:30$/);
    expect(formatShortDay("2026-12-20")).toBe("20 déc.");
  });
});

describe("champ datetime-local : une heure de Bruxelles", () => {
  it.each(DEVICE_ZONES)("écrit et relit le même instant sur un appareil réglé sur %s", (zone) => {
    process.env.TZ = zone;
    const instant = new Date("2026-12-20T13:05:42Z");
    expect(toDateTimeInput(instant)).toBe("2026-12-20T14:05");
    expect(toDateTimeInput(instant, true)).toBe("2026-12-20T14:05:42");
    expect(fromDateTimeInput("2026-12-20T14:05")?.toISOString()).toBe("2026-12-20T13:05:00.000Z");
    expect(fromDateTimeInput("2026-12-20T14:05:42")?.toISOString()).toBe(instant.toISOString());
    // Heure d'été : deux heures d'écart avec UTC.
    expect(fromDateTimeInput("2026-07-02T00:30")?.toISOString()).toBe("2026-07-01T22:30:00.000Z");
  });

  it("rend null pour une valeur vide ou incomplète, sans lever", () => {
    for (const value of ["", "2026-12-20", "2026-12-20T", "2026-02-30T10:00", "2026-12-20T25:00", "n'importe quoi"]) {
      expect(fromDateTimeInput(value)).toBeNull();
    }
  });
});

describe("rendez-vous créé hors ligne", () => {
  it.each(DEVICE_ZONES)("commence à l'heure de Bruxelles saisie sur un appareil réglé sur %s", (zone) => {
    process.env.TZ = zone;
    const empty = withSnapshot(emptyState(), {
      at: "2026-12-18T09:00:00.000Z",
      today: "2026-12-18",
      tasks: [],
      events: [],
      notes: [],
      contexts: [],
    });
    const state = queueEventCreate(
      empty,
      { title: "Café", startDate: "2026-12-19", startTime: "09:30", durationMinutes: 30 },
      { id: "11111111-1111-4111-8111-111111111111", now: new Date("2026-12-18T10:00:00Z") },
    );
    const event = offlineView(state).events.find((e) => e.title === "Café");
    expect(event?.start).toBe("2026-12-19T08:30:00.000Z");
    expect(event?.end).toBe("2026-12-19T09:00:00.000Z");
  });
});

// ── Garde-fous sur le code ─────────────────────────────────────────────────

function files(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    const path = join(dir, name);
    if (statSync(path).isDirectory()) files(path, out);
    else if (/\.tsx?$/.test(name)) out.push(path);
  }
  return out;
}

/** Le texte d'un appel, de sa parenthèse ouvrante à celle qui la ferme. */
function callText(source: string, open: number): string {
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "(") depth++;
    else if (source[i] === ")" && --depth === 0) return source.slice(open, i + 1);
  }
  return source.slice(open);
}

const lineOf = (source: string, index: number) => source.slice(0, index).split("\n").length;

describe("garde-fou : l'interface ne lit jamais le fuseau de l'appareil", () => {
  const screens = [...files("src/components"), ...files("src/app")];

  it("tout formateur de date nomme son fuseau", () => {
    const found: string[] = [];
    for (const path of screens) {
      const source = readFileSync(path, "utf8");
      for (const m of source.matchAll(/Intl\.DateTimeFormat\(|\.toLocale(?:Time|Date)String\(/g)) {
        const call = callText(source, m.index + m[0].length - 1);
        if (!call.includes("timeZone")) found.push(`${path}:${lineOf(source, m.index)}`);
      }
      // `toLocaleString` sert aussi aux nombres : on ne retient que celui d'une date construite sur place.
      for (const m of source.matchAll(/new Date\([^()]*\)\.toLocaleString\(/g)) {
        const call = callText(source, m.index + m[0].length - 1);
        if (!call.includes("timeZone")) found.push(`${path}:${lineOf(source, m.index)}`);
      }
    }
    expect(found, "passer par src/components/format.ts, ou nommer timeZone").toEqual([]);
  });

  it("aucun écran ne lit l'heure locale de l'appareil ni n'interprète une heure sans fuseau", () => {
    const found: string[] = [];
    for (const path of screens) {
      const source = readFileSync(path, "utf8");
      for (const m of source.matchAll(
        /\.(?:getHours|getMinutes|getDate|getMonth|getFullYear|getDay|getTimezoneOffset|setHours|setDate)\(/g,
      )) {
        found.push(`${path}:${lineOf(source, m.index)} ${m[0]}`);
      }
      // new Date(`${jour}T${heure}`) sans « Z » ni décalage : le navigateur prend son propre fuseau.
      for (const m of source.matchAll(/new Date\(`[^`]*T[^`]*`\)/g)) {
        if (!/Z`\)$|[+-]\d{2}:\d{2}`\)$/.test(m[0])) found.push(`${path}:${lineOf(source, m.index)} ${m[0]}`);
      }
    }
    expect(found, "utiliser zonedParts / zonedTimeToInstant (src/lib/time.ts) ou src/components/format.ts").toEqual([]);
  });
});

describe("garde-fou : « aujourd'hui » ne vient jamais de l'horloge de la base", () => {
  it("aucune requête du cœur n'utilise current_date", () => {
    const found: string[] = [];
    for (const path of [...files("src"), ...files("scripts")]) {
      const source = readFileSync(path, "utf8");
      for (const m of source.matchAll(/\bcurrent_date\b|now\(\)::date|current_timestamp::date/gi))
        found.push(`${path}:${lineOf(source, m.index)}`);
    }
    expect(found, "passer le jour en paramètre : localDate() de src/lib/time.ts").toEqual([]);
  });
});
