import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  anthropicSettings,
  authSecret,
  databaseUrl,
  encryptionKeyring,
  healthThresholds,
  logLevel,
  publicUrl,
  readSetting,
  sessionHours,
  setupToken,
  vapidConfig,
  weatherBaseUrl,
} from "@/lib/env";
import { ConfigError } from "@/lib/errors";

/** Configuration : chaque variable est validée avec un message qui dit quoi corriger. */
const KEY = "a".repeat(43) + "=";

describe("readSetting", () => {
  it("lit la variable, sinon le fichier désigné par NOM_FILE (secrets Docker)", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "sylas-env-"));
    const file = path.join(dir, "secret");
    writeFileSync(file, "  valeur-du-fichier\n");
    expect(readSetting({ X: " directe " }, "X")).toBe("directe");
    expect(readSetting({ X_FILE: file }, "X")).toBe("valeur-du-fichier");
    // La variable directe gagne sur le fichier.
    expect(readSetting({ X: "directe", X_FILE: file }, "X")).toBe("directe");
    expect(readSetting({ X: "   " }, "X")).toBeUndefined();
    expect(readSetting({}, "X")).toBeUndefined();
  });

  it("refuse un fichier illisible au lieu de continuer sans secret", () => {
    expect(() => readSetting({ X_FILE: "/chemin/inexistant" }, "X")).toThrow(ConfigError);
  });
});

describe("databaseUrl", () => {
  it("exige une URL postgresql://", () => {
    expect(() => databaseUrl({})).toThrow(/DATABASE_URL est requis/);
    expect(() => databaseUrl({ DATABASE_URL: "mysql://x@y/z" })).toThrow(/postgresql/);
    expect(() => databaseUrl({ DATABASE_URL: "pas une url" })).toThrow(ConfigError);
  });

  it("remplace le mot de passe par DATABASE_PASSWORD (secret séparé sur le NAS)", () => {
    const url = databaseUrl({
      DATABASE_URL: "postgresql://sylas:ancien@db:5432/sylas",
      DATABASE_PASSWORD: "n0uveau/secret",
    });
    expect(new URL(url).password).toBe("n0uveau%2Fsecret");
    expect(new URL(url).host).toBe("db:5432");
  });
});

describe("publicUrl", () => {
  it("accepte une origine seule, en https ou en http (développement)", () => {
    expect(publicUrl({ SYLAS_URL: "https://sylas.tailnet.ts.net" }).origin).toBe("https://sylas.tailnet.ts.net");
    expect(publicUrl({ SYLAS_URL: "http://localhost:3000/" }).origin).toBe("http://localhost:3000");
  });

  it("refuse un chemin, une requête ou un autre protocole", () => {
    expect(() => publicUrl({ SYLAS_URL: "https://sylas.example/app" })).toThrow(/origine seule/);
    expect(() => publicUrl({ SYLAS_URL: "https://sylas.example/?x=1" })).toThrow(/origine seule/);
    expect(() => publicUrl({ SYLAS_URL: "ftp://sylas.example" })).toThrow(/https/);
  });
});

describe("secrets", () => {
  it("exige un secret d'authentification d'au moins 32 caractères", () => {
    expect(() => authSecret({ BETTER_AUTH_SECRET: "court" })).toThrow(/32 caractères/);
    expect(authSecret({ BETTER_AUTH_SECRET: "x".repeat(32) })).toHaveLength(32);
  });

  it("lit le trousseau de chiffrement et explique une clé invalide", () => {
    expect(encryptionKeyring({ SYLAS_ENCRYPTION_KEYS: `k1:${KEY}` }).activeId).toBe("k1");
    expect(() => encryptionKeyring({ SYLAS_ENCRYPTION_KEYS: "k1:trop-courte" })).toThrow(/SYLAS_ENCRYPTION_KEYS invalide/);
  });

  it("accepte l'absence de jeton d'installation, mais pas un jeton trop court", () => {
    expect(setupToken({})).toBeUndefined();
    expect(() => setupToken({ SYLAS_SETUP_TOKEN: "court" })).toThrow(/24 caractères/);
    expect(setupToken({ SYLAS_SETUP_TOKEN: "t".repeat(24) })).toHaveLength(24);
  });
});

describe("vapidConfig", () => {
  it("désactive les notifications push quand aucune clé n'est fournie", () => {
    expect(vapidConfig({})).toBeNull();
  });

  it("exige les trois valeurs ensemble et un sujet mailto: ou https://", () => {
    expect(() => vapidConfig({ VAPID_PUBLIC_KEY: "pub" })).toThrow(/les trois ou aucun/);
    expect(() => vapidConfig({ VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv", VAPID_SUBJECT: "alex" })).toThrow(/mailto/);
    expect(vapidConfig({ VAPID_PUBLIC_KEY: "pub", VAPID_PRIVATE_KEY: "priv", VAPID_SUBJECT: "mailto:sylas@example.test" })).toEqual({
      publicKey: "pub",
      privateKey: "priv",
      subject: "mailto:sylas@example.test",
    });
  });
});

describe("réglages numériques", () => {
  it("applique les valeurs par défaut et les bornes", () => {
    expect(sessionHours({})).toBe(12);
    expect(sessionHours({ SYLAS_SESSION_HOURS: "4" })).toBe(4);
    expect(() => sessionHours({ SYLAS_SESSION_HOURS: "0" })).toThrow(/entre 1 et 168/);
    expect(() => sessionHours({ SYLAS_SESSION_HOURS: "douze" })).toThrow(ConfigError);
  });

  it("exige un seuil disque critique inférieur au seuil d'alerte", () => {
    const thresholds = healthThresholds({ SYLAS_DATA_DIR: "/data" });
    expect(thresholds).toMatchObject({ dataDir: "/data", diskWarningPercent: 15, diskCriticalPercent: 5, backupMaxAgeHours: 26 });
    expect(() => healthThresholds({ SYLAS_DISK_WARNING_PERCENT: "5", SYLAS_DISK_CRITICAL_PERCENT: "10" })).toThrow(/inférieur/);
  });

  it("valide le niveau des journaux techniques", () => {
    expect(logLevel({})).toBe("info");
    expect(logLevel({ LOG_LEVEL: "DEBUG" })).toBe("debug");
    expect(() => logLevel({ LOG_LEVEL: "bavard" })).toThrow(ConfigError);
  });
});

describe("services du lot 2 (Claude, météo)", () => {
  it("prend la clé Claude du serveur si elle est donnée, et l'API d'Anthropic par défaut", () => {
    expect(anthropicSettings({})).toEqual({ apiKey: undefined, baseUrl: "https://api.anthropic.com" });
    expect(anthropicSettings({ ANTHROPIC_API_KEY: "sk-ant-x", SYLAS_ANTHROPIC_BASE_URL: "http://127.0.0.1:4010/" })).toEqual({
      apiKey: "sk-ant-x",
      baseUrl: "http://127.0.0.1:4010",
    });
  });

  it("refuse une adresse en clair hors de la machine (Claude comme météo)", () => {
    expect(() => anthropicSettings({ SYLAS_ANTHROPIC_BASE_URL: "http://api.example.test" })).toThrow(ConfigError);
    expect(() => anthropicSettings({ SYLAS_ANTHROPIC_BASE_URL: "pas une url" })).toThrow(ConfigError);
    expect(weatherBaseUrl({})).toBe("https://api.open-meteo.com");
    expect(weatherBaseUrl({ SYLAS_WEATHER_BASE_URL: "http://localhost:4020/v1" })).toBe("http://localhost:4020");
    expect(() => weatherBaseUrl({ SYLAS_WEATHER_BASE_URL: "http://meteo.example.test" })).toThrow(ConfigError);
  });
});
