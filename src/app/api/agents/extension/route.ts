import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { publicUrl } from "@/lib/env";
import { zipStored } from "@/lib/zip";
import { failure } from "@/server/http";
import { requireOwnerApi } from "@/server/session";

/**
 * GET /api/agents/extension — l'extension Claude Desktop de SYLAS
 * (`sylas.mcpb`, lot 17) : le pont du dossier `mcp/`, avec l'adresse de ce
 * SYLAS déjà remplie. Alex n'a plus qu'à coller le jeton de l'agent, que
 * Claude Desktop range dans le trousseau. L'archive ne contient aucun secret.
 */
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    await requireOwnerApi(request);
    const root = join(process.cwd(), "mcp");
    const manifest = JSON.parse(await readFile(join(root, "manifest.json"), "utf8")) as {
      user_config: { sylas_url: Record<string, unknown> };
    };
    manifest.user_config.sylas_url.default = publicUrl().origin;
    const archive = zipStored([
      { name: "manifest.json", data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) },
      { name: "server/index.js", data: await readFile(join(root, "server", "index.js")) },
    ]);
    return new Response(new Uint8Array(archive), {
      headers: {
        "Content-Type": "application/zip",
        "Content-Disposition": 'attachment; filename="sylas.mcpb"',
        "Cache-Control": "no-store",
      },
    });
  } catch (error) {
    return failure(error);
  }
}
