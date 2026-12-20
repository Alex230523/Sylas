import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * POST /api/business/reperes-fiscaux { key, incomeYear, validated } — Alex valide (ou dévalide) un repère fiscal relevé
 * pour une année. La valeur n'est jamais lue dans la requête : c'est celle du relevé. Action `business.tax_param.validate`.
 */
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    await ownerAction(request, "business.tax_param.validate");
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
}
