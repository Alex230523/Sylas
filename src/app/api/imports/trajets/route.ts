import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerUploadAction } from "@/server/actions";
import { ridesReportText } from "@/domains/travel/rides";

/**
 * POST /api/imports/trajets (fichier des courses Uber ou Bolt, CSV ou JSON) —
 * les villes rejoignent la carte des Voyages (`travel.rides.import`). Le
 * fichier n'est pas gardé.
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 30 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const report = await ownerUploadAction(request, "travel.rides.import", MAX_BYTES, ({ file }) => {
      if (!file) throw new AppError("INVALID_INPUT", "joins le fichier des courses de ton export Uber ou Bolt");
      return { text: file.bytes.toString("utf8") };
    });
    return json({ ...report, message: ridesReportText(report) });
  } catch (error) {
    return failure(error);
  }
}
