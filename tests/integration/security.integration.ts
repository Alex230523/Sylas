import { getMigrations } from "better-auth/db/migration";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { listAudit } from "@/lib/audit/audit";
import { createAuth, type Auth } from "@/lib/auth/config";
import { assertSetupAllowed, ownerExists, ownerSecurity } from "@/lib/auth/owner";
import { resetOwnerSecurity } from "@/lib/auth/recovery";
import { listNotifications } from "@/lib/notifications/notifications";
import { createTestDatabase, type TestDatabase } from "../support/database";
import { secretFromUri, totpCode } from "../support/totp";

/**
 * Sécurité du compte (ADR 0008, 0046) : un seul propriétaire, inscription publique
 * coupée, mot de passe toujours suivi du code TOTP, codes de récupération à
 * usage unique, limitation des tentatives. Les passkeys sont testées de bout
 * en bout avec un authentificateur virtuel (tests/e2e).
 */
const ORIGIN = "http://localhost:3000";
const OWNER = { name: "Alex", email: "alex@example.test", password: "Phrase-de-passe-de-test-2026" };
const TOKEN = "jeton-installation-de-test-0123456789";

let db: TestDatabase;
let auth: Auth;

beforeAll(async () => {
  db = await createTestDatabase("security");
  auth = createAuth({ pool: db.pool, baseUrl: new URL(ORIGIN), secret: "secret-de-test-uniquement-0123456789abcdef", sessionHours: 12 });
});
afterAll(async () => {
  await db?.drop();
});

/** Appelle l'API Better Auth comme le ferait le navigateur. */
async function call(path: string, body?: unknown, cookie = "", ip = "100.64.0.10") {
  return auth.handler(
    new Request(`${ORIGIN}/api/auth${path}`, {
      method: body === undefined ? "GET" : "POST",
      headers: { origin: ORIGIN, "content-type": "application/json", cookie, "x-forwarded-for": ip, "user-agent": "vitest" },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  );
}

/** Cookies posés par une réponse, au format de l'en-tête Cookie (sans les cookies effacés). */
function cookies(response: Response, previous = ""): string {
  const jar = new Map(
    previous
      .split("; ")
      .filter(Boolean)
      .map((c) => [c.split("=")[0]!, c] as const),
  );
  for (const header of response.headers.getSetCookie()) {
    const pair = header.split(";")[0]!;
    const [name, value] = [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)];
    if (value) jar.set(name, pair);
    else jar.delete(name);
  }
  return [...jar.values()].join("; ");
}

async function session(cookie: string) {
  return (await call("/get-session", undefined, cookie)).json() as Promise<{ session: { id: string } } | null>;
}

let ownerId = "";
let totpSecret = "";
let backupCodes: string[] = [];

describe("installation du propriétaire", () => {
  it("a le schéma exact attendu par Better Auth", async () => {
    const result = await getMigrations(auth.options);
    expect(result.toBeCreated).toEqual([]);
    expect(result.toBeAdded).toEqual([]);
  });

  it("coupe l'inscription publique", async () => {
    const response = await call("/sign-up/email", OWNER);
    expect(response.status).toBe(404);
    expect(await ownerExists(db.pool)).toBe(false);
  });

  it("exige le jeton d'installation configuré", async () => {
    await expect(assertSetupAllowed(db.pool, TOKEN, undefined)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertSetupAllowed(db.pool, "mauvais-jeton", TOKEN)).rejects.toMatchObject({ code: "FORBIDDEN" });
    await expect(assertSetupAllowed(db.pool, TOKEN, TOKEN)).resolves.toBeUndefined();
  });

  it("crée le compte une seule fois ; tout compte suivant est un proche, jamais un second propriétaire", async () => {
    const created = await auth.api.signUpEmail({ body: OWNER, headers: new Headers({ origin: ORIGIN }) });
    ownerId = created.user.id;
    expect(await ownerExists(db.pool)).toBe(true);
    expect((await db.pool.query(`SELECT role FROM "user" WHERE id = $1`, [ownerId])).rows[0]).toEqual({ role: "owner" });
    await expect(assertSetupAllowed(db.pool, TOKEN, TOKEN)).rejects.toMatchObject({ code: "CONFLICT" });
    // Lot 16 : la base fixe le rôle elle-même. Même un « owner » demandé devient un proche…
    await db.pool.query(
      `INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt", role) VALUES ('x', 'X', 'x@x.test', false, now(), now(), 'owner')`,
    );
    expect((await db.pool.query(`SELECT role FROM "user" WHERE id = 'x'`)).rows[0]).toEqual({ role: "member" });
    // … qui ne devient jamais propriétaire, et le propriétaire ne cesse pas de l'être.
    await expect(db.pool.query(`UPDATE "user" SET role = 'owner' WHERE id = 'x'`)).rejects.toThrow(/rôle/);
    await expect(db.pool.query(`UPDATE "user" SET role = 'member' WHERE id = $1`, [ownerId])).rejects.toThrow(/rôle/);
    await db.pool.query(`DELETE FROM "user" WHERE id = 'x'`);
  });
});

describe("mot de passe et second facteur", () => {
  it("donne une sécurité incomplète tant que passkey et TOTP manquent", async () => {
    expect(await ownerSecurity(db.pool, ownerId)).toEqual({ twoFactorEnabled: false, passkeys: 0, complete: false });
  });

  it("active le TOTP avec 10 codes de récupération", async () => {
    const signIn = await call("/sign-in/email", { email: OWNER.email, password: OWNER.password });
    expect(signIn.status).toBe(200);
    const cookie = cookies(signIn);
    const enabled = await call("/two-factor/enable", { password: OWNER.password }, cookie);
    expect(enabled.status).toBe(200);
    const data = (await enabled.json()) as { totpURI: string; backupCodes: string[] };
    totpSecret = secretFromUri(data.totpURI);
    backupCodes = data.backupCodes;
    expect(backupCodes).toHaveLength(10);
    expect(new URL(data.totpURI).searchParams.get("issuer")).toBe("SYLAS");
    // Le TOTP n'est actif qu'après un premier code correct (preuve que l'iPhone l'a bien enregistré).
    const verified = await call("/two-factor/verify-totp", { code: totpCode(totpSecret) }, cookie);
    expect(verified.status).toBe(200);
    expect((await ownerSecurity(db.pool, ownerId)).twoFactorEnabled).toBe(true);
  });

  it("n'ouvre aucune session avec le mot de passe seul", async () => {
    const response = await call("/sign-in/email", { email: OWNER.email, password: OWNER.password }, "", "100.64.0.11");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ twoFactorRedirect: true });
    expect(await session(cookies(response))).toBeNull();
    const [entry] = await listAudit(db.pool, { limit: 1 });
    expect(entry).toMatchObject({ action: "auth.password_verified", ip_address: "100.64.0.11" });
  });

  it("ouvre la session après le code TOTP, et refuse un mauvais code", async () => {
    const pending = cookies(await call("/sign-in/email", { email: OWNER.email, password: OWNER.password }, "", "100.64.0.12"));
    const wrong = await call(
      "/two-factor/verify-totp",
      { code: "000000" === totpCode(totpSecret) ? "111111" : "000000" },
      pending,
      "100.64.0.12",
    );
    expect(wrong.status).toBe(401);
    const ok = await call("/two-factor/verify-totp", { code: totpCode(totpSecret) }, pending, "100.64.0.12");
    expect(ok.status).toBe(200);
    expect(await session(cookies(ok, pending))).not.toBeNull();
    const [entry] = await listAudit(db.pool, { limit: 1 });
    expect(entry).toMatchObject({ action: "auth.session_created", details: { method: "mot de passe + second facteur" } });
  });

  it("accepte un code de récupération une seule fois", async () => {
    const code = backupCodes[0]!;
    const first = cookies(await call("/sign-in/email", { email: OWNER.email, password: OWNER.password }, "", "100.64.0.13"));
    expect((await call("/two-factor/verify-backup-code", { code }, first, "100.64.0.13")).status).toBe(200);
    const second = cookies(await call("/sign-in/email", { email: OWNER.email, password: OWNER.password }, "", "100.64.0.13"));
    expect((await call("/two-factor/verify-backup-code", { code }, second, "100.64.0.13")).status).toBe(401);
  });

  it("remplace l'application d'authentification : l'ancien code ne marche plus", async () => {
    const pending = cookies(await call("/sign-in/email", { email: OWNER.email, password: OWNER.password }, "", "100.64.0.14"));
    const signedIn = cookies(await call("/two-factor/verify-backup-code", { code: backupCodes[1]! }, pending, "100.64.0.14"), pending);
    const disabled = await call("/two-factor/disable", { password: OWNER.password }, signedIn, "100.64.0.14");
    expect(disabled.status).toBe(200);
    const session1 = cookies(disabled, signedIn);
    const enabled = await call("/two-factor/enable", { password: OWNER.password }, session1, "100.64.0.14");
    expect(enabled.status).toBe(200);
    const session2 = cookies(enabled, session1);
    const oldSecret = totpSecret;
    totpSecret = secretFromUri(((await enabled.json()) as { totpURI: string }).totpURI);
    expect(totpSecret).not.toBe(oldSecret);
    expect((await call("/two-factor/verify-totp", { code: totpCode(totpSecret) }, session2, "100.64.0.14")).status).toBe(200);
    expect((await ownerSecurity(db.pool, ownerId)).twoFactorEnabled).toBe(true);

    const next = cookies(await call("/sign-in/email", { email: OWNER.email, password: OWNER.password }, "", "100.64.0.15"));
    const stale = totpCode(oldSecret) === totpCode(totpSecret) ? "000000" : totpCode(oldSecret);
    expect((await call("/two-factor/verify-totp", { code: stale }, next, "100.64.0.15")).status).toBe(401);
  });

  it("limite les essais de mot de passe (5 par minute et par adresse)", async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 6; i++) {
      statuses.push((await call("/sign-in/email", { email: OWNER.email, password: "mauvais-mot-de-passe" }, "", "100.64.0.99")).status);
    }
    expect(statuses.slice(0, 5).every((s) => s === 401)).toBe(true);
    expect(statuses[5]).toBe(429);
  });
});

describe("accès d'urgence (console du NAS)", () => {
  it("remet la sécurité à zéro et remplace le mot de passe, avec trace et alerte", async () => {
    const before = cookies(await call("/sign-in/email", { email: OWNER.email, password: OWNER.password }, "", "100.64.0.20"));
    await expect(resetOwnerSecurity(db.pool, { newPassword: "court" })).rejects.toMatchObject({ code: "INVALID_INPUT" });
    const result = await resetOwnerSecurity(db.pool, { newPassword: "Nouvelle-phrase-de-secours-2026" });
    expect(result).toMatchObject({ email: OWNER.email, passwordChanged: true });
    expect(result.sessionsClosed).toBeGreaterThanOrEqual(1);
    expect(await ownerSecurity(db.pool, ownerId)).toEqual({ twoFactorEnabled: false, passkeys: 0, complete: false });
    expect(await session(before)).toBeNull();

    // L'ancien mot de passe ne marche plus ; le nouveau ouvre une session (sécurité à reconfigurer).
    expect((await call("/sign-in/email", { email: OWNER.email, password: OWNER.password }, "", "100.64.0.21")).status).toBe(401);
    const after = await call("/sign-in/email", { email: OWNER.email, password: "Nouvelle-phrase-de-secours-2026" }, "", "100.64.0.21");
    expect(after.status).toBe(200);
    expect(await session(cookies(after))).not.toBeNull();

    const entries = await listAudit(db.pool, { limit: 10 });
    expect(entries.find((e) => e.action === "auth.recovery_used")).toMatchObject({ actor: "system", details: { passwordChanged: true } });
    const alerts = await listNotifications(db.pool, { limit: 10 });
    expect(alerts.some((n) => n.level === "critical" && n.title.startsWith("Accès d'urgence utilisé"))).toBe(true);
  });
});
