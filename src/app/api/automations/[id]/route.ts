import { z } from "zod";
import { customRuleInputSchema, deleteCustomRule, saveCustomRule, setRuleEnabled, setRuleSchedule } from "@/automations/store";
import { scheduleSchema } from "@/automations/schedule";
import { assertSameOrigin, failure, json, readJson, requestMeta } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/**
 * PATCH  /api/automations/:id { enabled?, schedule? } — interrupteur, horaire (null = horaire d'origine)
 * PUT    /api/automations/:id { name, description?, definition } — modifie une règle d'Alex
 * DELETE /api/automations/:id — supprime une règle d'Alex (celles de SYLAS se coupent)
 */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

const patchSchema = z
  .object({ enabled: z.boolean().optional(), schedule: scheduleSchema.nullable().optional() })
  .refine((v) => v.enabled !== undefined || v.schedule !== undefined, "rien à modifier");

export async function PATCH(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const patch = await readJson(request, patchSchema);
    if (patch.schedule !== undefined) await setRuleSchedule(getPool(), id, patch.schedule, "owner", requestMeta(request));
    if (patch.enabled !== undefined) await setRuleEnabled(getPool(), id, patch.enabled, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}

export async function PUT(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    const input = await readJson(request, customRuleInputSchema);
    return json({ rule: await saveCustomRule(getPool(), input, "owner", { id, meta: requestMeta(request) }) });
  } catch (error) {
    return failure(error);
  }
}

export async function DELETE(request: Request, { params }: Context) {
  try {
    assertSameOrigin(request);
    await requireOwnerApi(request);
    const { id } = await params;
    await deleteCustomRule(getPool(), id, "owner", requestMeta(request));
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
