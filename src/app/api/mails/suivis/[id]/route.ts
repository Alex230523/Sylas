import { z } from "zod";
import { failure, json, uuidParam } from "@/server/http";
import { ownerAction } from "@/server/actions";

/** PATCH /api/mails/suivis/:id — { days?, remaining? } : délai de ce fil, ou ce qui manque encore (`mail.followup.update`). */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };
const patch = z.strictObject({ days: z.unknown(), remaining: z.unknown() }).partial();

export async function PATCH(request: Request, { params }: Context) {
  try {
    const id = uuidParam((await params).id);
    return json({ followup: await ownerAction(request, "mail.followup.update", (body) => ({ ...patch.parse(body), id })) });
  } catch (error) {
    return failure(error);
  }
}
