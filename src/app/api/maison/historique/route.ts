import { failure, json } from "@/server/http";
import { ownerAction } from "@/server/actions";

/**
 * Historique des capteurs d'ambiance (ADR 0059).
 *
 * POST   /api/maison/historique { entityId }          — suivre un capteur. Action `home.sensor.track`.
 * PATCH  /api/maison/historique { days }              — durée de garde. Action `home.history.retention`.
 */
export const dynamic = "force-dynamic";

const handle = (name: "home.sensor.track" | "home.history.retention") => async (request: Request) => {
  try {
    await ownerAction(request, name);
    return json({ ok: true });
  } catch (error) {
    return failure(error);
  }
};

export const POST = handle("home.sensor.track");
export const PATCH = handle("home.history.retention");
