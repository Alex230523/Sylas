import { describe, expect, it } from "vitest";
import { handleMcpMessage } from "@/actions/mcp";
import { zipStored } from "@/lib/zip";
import { createBridge, endpointOf } from "../../mcp/server/index.js";

/** MCP de SYLAS (lot 17, partie 2) : protocole, pont de Claude Desktop, archive de l'extension. */
const ctx = {} as Parameters<typeof handleMcpMessage>[0];

describe("protocole", () => {
  it("s'initialise en reprenant une version connue, sinon la sienne", async () => {
    const known = await handleMcpMessage(ctx, { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-03-26" } });
    expect(known).toMatchObject({ id: 1, result: { protocolVersion: "2025-03-26", serverInfo: { name: "sylas" } } });
    const other = await handleMcpMessage(ctx, { jsonrpc: "2.0", id: 2, method: "initialize", params: { protocolVersion: "1999-01-01" } });
    expect((other as { result: { protocolVersion: string } }).result.protocolVersion).toBe("2025-06-18");
  });

  it("ne répond rien à une notification, refuse une méthode inconnue ou un lot", async () => {
    expect(await handleMcpMessage(ctx, { jsonrpc: "2.0", method: "notifications/initialized" })).toBeNull();
    expect(await handleMcpMessage(ctx, { jsonrpc: "2.0", id: 3, method: "resources/list" })).toMatchObject({ error: { code: -32601 } });
    expect(await handleMcpMessage(ctx, [{ jsonrpc: "2.0", id: 4, method: "ping" }])).toMatchObject({ error: { code: -32600 } });
    expect(await handleMcpMessage(ctx, { jsonrpc: "2.0", id: 5, method: "ping" })).toEqual({ jsonrpc: "2.0", id: 5, result: {} });
  });
});

describe("pont de Claude Desktop", () => {
  it("n'accepte que HTTPS, sauf sur la machine elle-même", () => {
    expect(endpointOf("https://sylas.exemple.ts.net/chemin")).toBe("https://sylas.exemple.ts.net/api/agents/v1/mcp");
    expect(endpointOf("http://127.0.0.1:3000")).toBe("http://127.0.0.1:3000/api/agents/v1/mcp");
    expect(endpointOf("http://sylas.exemple.ts.net")).toBeNull();
    expect(endpointOf("pas une adresse")).toBeNull();
  });

  function bridge(response: () => Promise<Response>) {
    const written: unknown[] = [];
    const sent: RequestInit[] = [];
    const forward = createBridge({
      url: "https://sylas.exemple.ts.net",
      token: "sylas_agt_essai",
      fetchImpl: (async (_url: string, init: RequestInit) => {
        sent.push(init);
        return response();
      }) as unknown as typeof fetch,
      write: (m) => written.push(m),
    });
    return { forward, written, sent };
  }

  it("transmet le message avec le jeton, rend la réponse, se tait sur un 202", async () => {
    const ok = bridge(async () => Response.json({ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18" } }));
    await ok.forward(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }));
    expect((ok.sent[0]!.headers as Record<string, string>).Authorization).toBe("Bearer sylas_agt_essai");
    expect(ok.written).toEqual([{ jsonrpc: "2.0", id: 1, result: { protocolVersion: "2025-06-18" } }]);
    await ok.forward(JSON.stringify({ jsonrpc: "2.0", id: 2, method: "ping" }));
    expect((ok.sent[1]!.headers as Record<string, string>)["MCP-Protocol-Version"]).toBe("2025-06-18");
    const quiet = bridge(async () => new Response(null, { status: 202 }));
    await quiet.forward(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" }));
    expect(quiet.written).toEqual([]);
  });

  it("dit pourquoi SYLAS refuse ou ne répond pas", async () => {
    const refused = bridge(async () => Response.json({ error: "UNAUTHENTICATED" }, { status: 401 }));
    await refused.forward(JSON.stringify({ jsonrpc: "2.0", id: 7, method: "tools/list" }));
    expect(refused.written[0]).toMatchObject({ id: 7, error: { message: expect.stringContaining("jeton refusé") } });
    const down = bridge(async () => {
      throw new TypeError("fetch failed");
    });
    await down.forward(JSON.stringify({ jsonrpc: "2.0", id: 8, method: "tools/list" }));
    expect(down.written[0]).toMatchObject({ id: 8, error: { message: expect.stringContaining("Tailscale") } });
  });

  it("sans adresse ni jeton, répond une erreur claire sans rien envoyer", async () => {
    const written: unknown[] = [];
    let calls = 0;
    const forward = createBridge({
      url: "",
      token: "",
      fetchImpl: (async () => {
        calls++;
        return new Response();
      }) as unknown as typeof fetch,
      write: (m) => written.push(m),
    });
    await forward(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize" }));
    expect(calls).toBe(0);
    expect(written[0]).toMatchObject({ id: 1, error: { message: expect.stringContaining("pas configurée") } });
  });
});

describe("archive de l'extension", () => {
  it("écrit un ZIP lisible : signatures, noms, contenu intact", () => {
    const data = Buffer.from("console.log('SYLAS');\n");
    const zip = zipStored([{ name: "server/index.js", data }], new Date(2026, 11, 17, 12, 0, 0));
    expect(zip.readUInt32LE(0)).toBe(0x04034b50);
    expect(zip.subarray(30, 45).toString()).toBe("server/index.js");
    expect(zip.subarray(45, 45 + data.length).equals(data)).toBe(true);
    expect(zip.readUInt32LE(zip.length - 22)).toBe(0x06054b50);
    expect(() => zipStored([{ name: "../dehors", data }])).toThrow();
  });
});
