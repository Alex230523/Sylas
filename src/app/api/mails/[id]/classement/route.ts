import { previewRule, rulePreviewInput } from "@/domains/mail/rules";
import { failure, json, uuidParam } from "@/server/http";
import { getPool } from "@/server/runtime";
import { requireOwnerApi } from "@/server/session";

/** GET /api/mails/:id/classement?portee=…&genre=…&cible=… — la portée d'une règle et le nombre de mails concernés, sans rien changer. */
export const dynamic = "force-dynamic";

type Context = { params: Promise<{ id: string }> };

export async function GET(request: Request, { params }: Context) {
  try {
    await requireOwnerApi(request);
    const q = new URL(request.url).searchParams;
    const input = rulePreviewInput.parse({
      mailId: uuidParam((await params).id),
      scope: q.get("portee"),
      kind: q.get("genre"),
      targetId: q.get("cible"),
    });
    return json(await previewRule(getPool(), input));
  } catch (error) {
    return failure(error);
  }
}
