import { z } from "zod";
import { AppError } from "../../lib/errors";

/**
 * Branchement d'Actual Budget depuis Réglages › Finances (ADR 0026), par
 * l'API HTTP de son serveur, celle qu'utilise l'application Actual elle-même :
 * version, connexion par le mot de passe, liste des budgets, déconnexion.
 *
 * Volontairement sans @actual-app/api : cette bibliothèque (moteur SQLite,
 * 40 Mo) ne vit que dans le worker. Le web n'en a besoin que pour savoir si
 * le mot de passe est bon et quels budgets existent.
 *
 * Le mot de passe ne part qu'à l'adresse configurée, jamais dans un message
 * d'erreur ni un journal.
 */
export type ActualServerBudget = {
  /** Identifiant de synchronisation (« groupId » chez Actual, « Sync ID » dans ses réglages). */
  syncId: string;
  name: string;
  /** Chiffré de bout en bout dans Actual : il faut aussi son mot de passe de chiffrement. */
  encrypted: boolean;
};

export type ActualServerInfo = { version: string | null; budgets: ActualServerBudget[] };

type Options = { fetch?: typeof fetch; signal?: AbortSignal };

const loginSchema = z.object({
  status: z.string(),
  reason: z.string().optional(),
  data: z.object({ token: z.string().min(1) }).nullish(),
});
const filesSchema = z.object({
  status: z.string(),
  data: z
    .array(
      z.object({
        groupId: z.string().nullish(),
        name: z.string().nullish(),
        encryptKeyId: z.string().nullish(),
        deleted: z.union([z.number(), z.boolean()]).nullish(),
      }),
    )
    .default([]),
});
const infoSchema = z.object({ build: z.object({ version: z.string().nullish() }).nullish() });

/** Adresse du serveur, sans barre finale ; refuse tout ce qui n'est pas http(s) sans identifiants. */
export function actualBaseUrl(raw: string): string {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError("INVALID_INPUT", "adresse d'Actual invalide");
  }
  if (!["http:", "https:"].includes(url.protocol) || url.username || url.password) {
    throw new AppError("INVALID_INPUT", "adresse d'Actual invalide : http(s)://hôte:port, sans identifiant");
  }
  return url.origin + url.pathname.replace(/\/+$/, "");
}

async function request(base: string, path: string, init: RequestInit, options: Options): Promise<unknown> {
  const doFetch = options.fetch ?? fetch;
  let response: Response;
  try {
    response = await doFetch(`${base}${path}`, { ...init, redirect: "error", signal: options.signal ?? AbortSignal.timeout(15_000) });
  } catch {
    throw new AppError("UNAVAILABLE", "Actual ne répond pas à cette adresse : vérifie que le profil « finances » est démarré sur le NAS");
  }
  if (response.status >= 500) throw new AppError("UNAVAILABLE", `Actual répond une erreur (${response.status})`);
  try {
    return await response.json();
  } catch {
    throw new AppError("UNAVAILABLE", "cette adresse ne répond pas comme un serveur Actual");
  }
}

/**
 * Essaie le mot de passe et rend la version du serveur et ses budgets.
 * Erreurs claires : mot de passe refusé, serveur jamais ouvert, injoignable.
 */
export async function inspectActualServer(
  input: { serverUrl: string; password: string },
  options: Options = {},
): Promise<ActualServerInfo> {
  const base = actualBaseUrl(input.serverUrl);
  const info = infoSchema.safeParse(await request(base, "/info", { method: "GET" }, options));
  const login = loginSchema.safeParse(
    await request(
      base,
      "/account/login",
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ loginMethod: "password", password: input.password }),
      },
      options,
    ),
  );
  if (!login.success) throw new AppError("UNAVAILABLE", "cette adresse ne répond pas comme un serveur Actual");
  if (login.data.status !== "ok" || !login.data.data?.token) {
    const reason = login.data.reason ?? "";
    if (reason === "invalid-password") throw new AppError("INVALID_INPUT", "mot de passe refusé par Actual");
    if (/bootstrap/.test(reason)) {
      throw new AppError(
        "INVALID_INPUT",
        "Actual n'a pas encore de mot de passe : ouvre-le une première fois dans le navigateur pour le choisir",
      );
    }
    throw new AppError("INVALID_INPUT", `Actual refuse la connexion (${reason.slice(0, 60) || "raison inconnue"})`);
  }
  const token = login.data.data.token;
  try {
    const files = filesSchema.safeParse(
      await request(base, "/sync/list-user-files", { method: "GET", headers: { "x-actual-token": token } }, options),
    );
    if (!files.success || files.data.status !== "ok") throw new AppError("UNAVAILABLE", "Actual n'a pas donné la liste des budgets");
    const budgets = files.data.data
      .filter((f) => !f.deleted && f.groupId)
      .map((f) => ({ syncId: f.groupId!, name: (f.name ?? "").trim() || "Budget sans nom", encrypted: Boolean(f.encryptKeyId) }))
      .sort((a, b) => a.name.localeCompare(b.name, "fr"));
    return { version: info.success ? (info.data.build?.version ?? null) : null, budgets };
  } finally {
    // La session ouverte pour lire la liste ne sert plus : on la ferme chez Actual.
    await request(
      base,
      "/account/logout",
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ token }) },
      options,
    ).catch(() => undefined);
  }
}
