import { redirect } from "next/navigation";
import { requireOwnerPage } from "@/server/session";

/**
 * Les livres vivent dans Bibliothèque depuis le 30/12/2026 (demande d'Alex) : recherche en haut, bouton « + » pour
 * ajouter. L'ancienne adresse y mène, filtre compris ; les fiches (`/inventaire/livres/<id>`) ne bougent pas.
 */
export default async function BooksPage({ searchParams }: { searchParams: Promise<{ etat?: string; q?: string }> }) {
  await requireOwnerPage();
  const { etat, q } = await searchParams;
  const params = new URLSearchParams();
  if (q) params.set("q", q.slice(0, 200));
  if (etat) params.set("etat", etat.slice(0, 40));
  redirect(`/inventaire/bibliotheque${params.size ? `?${params}` : ""}`);
}
