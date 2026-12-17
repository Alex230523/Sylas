#!/usr/bin/env node
/**
 * Pont MCP de SYLAS pour Claude Desktop (lot 17, ADR 0047).
 *
 * Claude Desktop lance ce fichier avec son propre Node (extension `.mcpb`,
 * téléchargée depuis Réglages › Agents) et lui parle MCP sur l'entrée et la
 * sortie standard. Le pont n'a aucune logique : il transmet chaque message à
 * SYLAS (`/api/agents/v1/mcp`, par Tailscale) avec le jeton de l'agent, et
 * rend la réponse. Tout se décide chez SYLAS : droits, matrice, journal.
 *
 * Aucune dépendance, exprès : ce fichier est tout ce que l'extension contient.
 * La sortie standard ne porte que du JSON-RPC ; les messages pour Alex vont
 * sur la sortie d'erreur (journaux de Claude Desktop).
 */
import { createInterface } from "node:readline";
import { pathToFileURL } from "node:url";

const TIMEOUT_MS = 30_000;

/** L'adresse MCP de SYLAS : HTTPS obligatoire, sauf sur la machine elle-même (essais). */
export function endpointOf(base) {
  let url;
  try {
    url = new URL(base);
  } catch {
    return null;
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) return null;
  return new URL("/api/agents/v1/mcp", url.origin).href;
}

const REFUSALS = {
  401: "jeton refusé : révoqué, expiré ou mal recopié (Réglages › Agents)",
  403: "refusé par SYLAS (arrêt général, ou origine refusée)",
  429: "trop d'appels : débit de l'agent dépassé",
};

function errorFor(id, message) {
  return { jsonrpc: "2.0", id: id ?? null, error: { code: -32000, message: `SYLAS : ${message}` } };
}

export function createBridge({ url, token, fetchImpl = fetch, write, log = () => {} }) {
  const endpoint = endpointOf(url ?? "");
  const configured = endpoint && typeof token === "string" && token.startsWith("sylas_agt_");
  if (!configured) log("SYLAS : adresse (https://…) ou jeton (sylas_agt_…) manquant dans les réglages de l'extension.");
  let protocolVersion = null;

  /** Transmet une ligne JSON-RPC à SYLAS et écrit la réponse, s'il y en a une. */
  return async function forward(line) {
    if (!line.trim()) return;
    let message;
    try {
      message = JSON.parse(line);
    } catch {
      write({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "JSON illisible" } });
      return;
    }
    const id = message && typeof message === "object" ? message.id : undefined;
    const answers = id !== undefined && id !== null;
    if (!configured) {
      if (answers) write(errorFor(id, "extension pas configurée (adresse de SYLAS et jeton de l'agent)"));
      return;
    }
    try {
      const response = await fetchImpl(endpoint, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
          Accept: "application/json, text/event-stream",
          ...(protocolVersion ? { "MCP-Protocol-Version": protocolVersion } : {}),
        },
        body: JSON.stringify(message),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.status === 202) return;
      const body = await response.text();
      if (response.ok) {
        const parsed = JSON.parse(body);
        if (message.method === "initialize" && parsed?.result?.protocolVersion) protocolVersion = parsed.result.protocolVersion;
        write(parsed);
        return;
      }
      let detail = REFUSALS[response.status];
      try {
        detail = JSON.parse(body).message ?? detail;
      } catch {
        // Pas de JSON : le message par défaut suffit.
      }
      log(`SYLAS a répondu ${response.status}.`);
      if (answers) write(errorFor(id, detail ?? `réponse ${response.status}`));
    } catch {
      log("SYLAS injoignable.");
      if (answers) write(errorFor(id, "injoignable : Tailscale est-il actif sur ce Mac, et SYLAS allumé ?"));
    }
  };
}

async function main() {
  const forward = createBridge({
    url: process.env.SYLAS_URL,
    token: process.env.SYLAS_AGENT_TOKEN,
    write: (message) => process.stdout.write(`${JSON.stringify(message)}\n`),
    log: (text) => process.stderr.write(`${text}\n`),
  });
  const pending = new Set();
  const lines = createInterface({ input: process.stdin, crlfDelay: Infinity });
  lines.on("line", (line) => {
    const task = forward(line).finally(() => pending.delete(task));
    pending.add(task);
  });
  lines.on("close", async () => {
    await Promise.allSettled([...pending]);
    process.exit(0);
  });
}

// Lancé par Claude Desktop (ou à la main) : le pont démarre. Importé par un test : il attend.
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
