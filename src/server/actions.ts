import "server-only";
import { z } from "zod";
import type { ActionName, ActionOf } from "@/actions/registry";
import { runAction } from "@/actions/run";
import { assertSameOrigin, readJson, requestMeta } from "./http";
import { getPool } from "./runtime";
import { requireOwnerApi } from "./session";

/**
 * La porte d'une route d'Alex vers la couche d'actions (lot 15) : même
 * origine, session, corps JSON borné, puis l'action. La route garde ce qui
 * est à elle — l'adresse, le code de réponse — et ne touche plus aux tables.
 *
 *   const task = await ownerAction(request, "tasks.update", (body) => ({ id, patch: body }));
 */
export async function ownerAction<N extends ActionName>(
  request: Request,
  name: N,
  input: (body: unknown) => unknown = (body) => body,
): Promise<Awaited<ReturnType<ActionOf<N>["run"]>>> {
  assertSameOrigin(request);
  await requireOwnerApi(request);
  const body = await readJson(request, z.unknown());
  return runAction(getPool(), { kind: "owner" }, name, input(body), requestMeta(request));
}
