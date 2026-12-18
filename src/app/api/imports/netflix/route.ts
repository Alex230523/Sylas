import { AppError } from "@/lib/errors";
import { failure, json } from "@/server/http";
import { ownerUploadAction } from "@/server/actions";
import { netflixReportText } from "@/domains/streameo/netflix";

/**
 * POST /api/imports/netflix (fichier ViewingActivity.csv) — films et épisodes
 * vus, d'après l'export RGPD de Netflix (`streameo.netflix.import`). Le
 * fichier n'est pas gardé.
 */
export const dynamic = "force-dynamic";

const MAX_BYTES = 20 * 1024 * 1024;

export async function POST(request: Request) {
  try {
    const report = await ownerUploadAction(request, "streameo.netflix.import", MAX_BYTES, ({ file }) => {
      if (!file) throw new AppError("INVALID_INPUT", "joins le fichier ViewingActivity.csv de ton export Netflix");
      return { csv: file.bytes.toString("utf8") };
    });
    return json({ ...report, message: netflixReportText(report) });
  } catch (error) {
    return failure(error);
  }
}
