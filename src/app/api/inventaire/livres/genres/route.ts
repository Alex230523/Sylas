import { z } from "zod";
import { acceptGenres, acceptGenresSchema } from "@/domains/inventory/genres";
import { assertSameOrigin, failure, json, readJson } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** POST /api/inventaire/livres/genres — Alex valide (ou corrige) des genres proposés, un ou plusieurs d'un coup. */
export const dynamic = "force-dynamic";

const schema = z.object({ books: acceptGenresSchema });

export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const input = await readJson(request, schema, 128 * 1024);
    return json({ count: await acceptGenres(getPool(), input.books, "owner") });
  } catch (error) {
    return failure(error);
  }
}
