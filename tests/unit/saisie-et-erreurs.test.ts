import { afterEach, describe, expect, it, vi } from "vitest";
import { api } from "@/components/use-api";
import { assertSecretExpiry, oauthAppInputSchema } from "@/connectors/oauth";
import { localDaySchema } from "@/lib/dates";
import { isLocalDate } from "@/lib/time";

/**
 * Correctifs du 17/12 : une date tapée de travers (l'an 0008) ne passe plus,
 * le secret d'une application déjà enregistrée peut rester vide, et chaque
 * échec d'un appel au serveur a une raison lisible.
 */
describe("dates saisies", () => {
  it("refuse une année hors de toute plausibilité", () => {
    expect(isLocalDate("0008-03-01")).toBe(false);
    expect(isLocalDate("1849-12-31")).toBe(false);
    expect(isLocalDate("2201-01-01")).toBe(false);
    expect(isLocalDate("2027-02-29")).toBe(false);
    expect(isLocalDate("2028-02-29")).toBe(true);
    expect(localDaySchema.safeParse("0008-03-01").success).toBe(false);
    expect(localDaySchema.safeParse("2027-06-30").success).toBe(true);
  });

  it("borne la fin de validité d'un secret entre aujourd'hui et trois ans", () => {
    const now = new Date("2026-12-17T10:00:00Z");
    expect(() => assertSecretExpiry("2026-12-16", now)).toThrow(/déjà passée/);
    expect(() => assertSecretExpiry("2030-01-01", now)).toThrow(/avant 3 ans/);
    expect(() => assertSecretExpiry("2028-12-17", now)).not.toThrow();
    expect(() => assertSecretExpiry(null, now)).not.toThrow();
  });
});

describe("application OAuth", () => {
  it("accepte un secret vide (le secret enregistré est gardé), pas un secret trop court", () => {
    const base = { provider: "google", clientId: "1234567890-e2e.apps.googleusercontent.test" } as const;
    expect(oauthAppInputSchema.parse({ ...base, clientSecret: "" }).clientSecret).toBeUndefined();
    expect(oauthAppInputSchema.parse(base).clientSecret).toBeUndefined();
    expect(oauthAppInputSchema.safeParse({ ...base, clientSecret: "court" }).success).toBe(false);
  });
});

describe("appels au serveur", () => {
  it("une petite écriture survit à la fermeture de la page ; une lecture ou un gros corps, non", async () => {
    const seen: RequestInit[] = [];
    vi.stubGlobal("fetch", async (_url: string, init: RequestInit) => {
      seen.push(init);
      return new Response(JSON.stringify({ data: {} }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    await api("/api/essai", { body: { titre: "court" } });
    await api("/api/essai");
    await api("/api/essai", { method: "DELETE" });
    await api("/api/essai", { body: { texte: "x".repeat(9_000) } });
    expect(seen.map((init) => init.keepalive)).toEqual([true, false, true, false]);
  });

  afterEach(() => vi.unstubAllGlobals());

  const respond = (response: Response | Error) =>
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        if (response instanceof Error) throw response;
        return response;
      }),
    );

  it("dit que SYLAS ne répond pas quand le réseau manque", async () => {
    respond(new TypeError("Load failed"));
    await expect(api("/api/mail/accounts", { body: {} })).rejects.toMatchObject({ code: "NETWORK", message: /SYLAS ne répond pas/ });
  });

  it("dit le code HTTP quand un relais répond une page d'erreur", async () => {
    respond(new Response("<html>Bad gateway</html>", { status: 502 }));
    await expect(api("/api/mail/accounts", { body: {} })).rejects.toMatchObject({ message: /HTTP 502/ });
  });

  it("refuse un succès qui n'est pas du JSON au lieu de le prendre pour une réponse vide", async () => {
    respond(new Response("<html>Connexion</html>", { status: 200 }));
    await expect(api("/api/mail/accounts", { body: {} })).rejects.toMatchObject({ code: "BAD_RESPONSE" });
  });

  it("garde le message précis du serveur", async () => {
    respond(Response.json({ error: "INVALID_INPUT", message: "saisis le secret client" }, { status: 400 }));
    await expect(api("/api/mail/oauth-apps", { method: "PUT", body: {} })).rejects.toMatchObject({ message: "Saisis le secret client." });
  });

  it("accepte une réponse vide (204)", async () => {
    respond(new Response(null, { status: 204 }));
    await expect(api("/api/mail/accounts/x", { method: "DELETE" })).resolves.toEqual({});
  });
});
