import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerUploadAction } from "@/server/actions";
import { amazonReportText } from "@/domains/inventory/amazon";

/**
 * POST /api/imports/amazon (fichier Retail.OrderHistory.1.csv) — articles
 * commandés, d'après l'export RGPD d'Amazon (`inventory.amazon.import`). Ils
 * attendent leur tri ; le fichier n'est pas gardé.
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 30 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const report = await ownerUploadAction(request, "inventory.amazon.import", MAX_BYTES, ({ file }) => {
      if (!file) throw new AppError("INVALID_INPUT", "joins le fichier Retail.OrderHistory.1.csv de ton export Amazon");
      return { csv: file.bytes.toString("utf8") };
    });
    return json({ ...report, message: amazonReportText(report) });
  } catch (error) {
    return failure(error);
  }
}
