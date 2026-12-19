import "server-only";
import { isRecentAuth } from "@/lib/auth/owner";
import { localDate } from "@/lib/time";
import { habitHistoryViews } from "@/domains/journal/habits";
import { getKeyring, getPool } from "./runtime";
import type { OwnerSession } from "./session";

/**
 * L'historique des habitudes, pour la page et la fenêtre (plan unique 23). Les minutes d'Apple Santé
 * sont chiffrées : elles ne se lisent qu'avec une reconfirmation de moins de 30 minutes, comme le
 * dossier santé. Sans elle, la grille garde les coches, et dit que la mesure est masquée.
 */
export async function loadHabitHistory(session: OwnerSession) {
  const today = localDate();
  const recent = isRecentAuth(session.sessionCreatedAt);
  const views = await habitHistoryViews(getPool(), today, { keyring: recent ? getKeyring() : null });
  const fromHealth = views["14j"].some((r) => r.habit.measure?.kind === "minutes" && r.habit.measure.source === "apple_sante");
  return { views, today, healthLocked: fromHealth && !recent };
}
