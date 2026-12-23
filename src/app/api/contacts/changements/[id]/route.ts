import { z } from "zod";
import { ownerAction } from "@/server/actions";
import { failure, json, uuidParam } from "@/server/http";

/** POST { factOn } — corriger la date du fait (`crm.change.date`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const body = z.strictObject({ factOn: z.unknown() });

export async function POST(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json(await ownerAction(request, "crm.change.date", (raw) => ({ id, ...body.parse(raw) })));
  } catch (error) {
    return failure(error);
  }
}
