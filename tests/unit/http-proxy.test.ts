import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { z } from "zod";
import { AppError } from "@/lib/errors";
import { assertSameOrigin, failure, readJson, requestMeta } from "@/server/http";
import { proxy } from "@/proxy";

/** Garde-fous HTTP communs aux routes API, et politique de sécurité du contenu. */
const ORIGIN = "https://sylas.tailnet.ts.net";
let saved: string | undefined;

beforeEach(() => {
  saved = process.env.SYLAS_URL;
  process.env.SYLAS_URL = ORIGIN;
});
afterEach(() => {
  if (saved === undefined) delete process.env.SYLAS_URL;
  else process.env.SYLAS_URL = saved;
});

const post = (body: string, headers: Record<string, string> = {}) =>
  new Request(`${ORIGIN}/api/test`, { method: "POST", body, headers: { origin: ORIGIN, ...headers } });

describe("routes API", () => {
  it("refuse une requête venue d'un autre site (CSRF)", () => {
    expect(() => assertSameOrigin(post("{}"))).not.toThrow();
    expect(() => assertSameOrigin(post("{}", { origin: "https://pirate.test" }))).toThrow(AppError);
    expect(() => assertSameOrigin(new Request(`${ORIGIN}/api/test`, { method: "POST" }))).toThrow(/INVALID_ORIGIN/);
  });

  it("valide le corps JSON et borne sa taille", async () => {
    const schema = z.object({ label: z.string().min(1) });
    await expect(readJson(post('{"label":"Perso"}'), schema)).resolves.toEqual({ label: "Perso" });
    await expect(readJson(post('{"label":""}'), schema)).rejects.toThrow(z.ZodError);
    await expect(readJson(post("{pas du json"), schema)).rejects.toThrow(SyntaxError);
    await expect(readJson(post(JSON.stringify({ label: "x".repeat(200) })), schema, 100)).rejects.toThrow(/TOO_LARGE/);
  });

  it("répond par un code d'erreur stable, sans détail interne", async () => {
    const notFound = failure(new AppError("NOT_FOUND"));
    expect(notFound.status).toBe(404);
    expect(await notFound.json()).toEqual({ error: "NOT_FOUND" });
    const precise = failure(new AppError("FORBIDDEN", "jeton d'installation incorrect"));
    expect(await precise.json()).toEqual({ error: "FORBIDDEN", message: "jeton d'installation incorrect" });
    expect(notFound.headers.get("cache-control")).toBe("private, no-store");
    expect((await failure(new SyntaxError("x")).json()).error).toBe("INVALID_INPUT");
  });

  it("lit l'adresse du client derrière Caddy", () => {
    const meta = requestMeta(post("{}", { "x-forwarded-for": "100.64.0.7, 172.18.0.2", "user-agent": "iPhone" }));
    expect(meta).toEqual({ ipAddress: "100.64.0.7", userAgent: "iPhone" });
  });
});

describe("politique de sécurité du contenu (src/proxy.ts)", () => {
  it("pose un nonce neuf à chaque page, sans 'unsafe-eval' hors développement", () => {
    const first = proxy(new NextRequest("http://localhost:3000/")).headers.get("content-security-policy")!;
    const second = proxy(new NextRequest("http://localhost:3000/")).headers.get("content-security-policy")!;
    const nonce = /'nonce-([^']+)'/.exec(first)?.[1];
    expect(nonce).toBeTruthy();
    expect(second).not.toContain(nonce);
    expect(first).toContain("'strict-dynamic'");
    expect(first).toContain("frame-ancestors 'none'");
    expect(first).toContain("object-src 'none'");
    expect(first).not.toContain("unsafe-eval");
    expect(first).not.toContain("upgrade-insecure-requests");
  });

  it("force le HTTPS quand Caddy signale une requête https", () => {
    const request = new NextRequest("http://web:3000/", { headers: { "x-forwarded-proto": "https" } });
    expect(proxy(request).headers.get("content-security-policy")).toContain("upgrade-insecure-requests");
  });
});
