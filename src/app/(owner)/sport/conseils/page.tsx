import { redirect } from "next/navigation";
import { requireOwnerPage } from "@/server/session";

/**
 * L'ancienne page « Conseils » (plan unique 44). Depuis le 31/12/2026, la semaine proposée par les règles est
 * dans Sport › Plan, avec le reste du conseiller : cette adresse y renvoie, en gardant la semaine et les filtres.
 */
export default async function CoachPage({
  searchParams,
}: {
  searchParams: Promise<{ semaine?: string; salle?: string; course?: string; filtre?: string }>;
}) {
  await requireOwnerPage();
  const query = await searchParams;
  const params = new URLSearchParams();
  for (const key of ["semaine", "salle", "course", "filtre"] as const) {
    const value = query[key];
    if (typeof value === "string" && /^[0-9-]{1,10}$/.test(value)) params.set(key, value);
  }
  const text = params.toString();
  redirect(`/sport/plan${text ? `?${text}` : ""}#proposition`);
}
