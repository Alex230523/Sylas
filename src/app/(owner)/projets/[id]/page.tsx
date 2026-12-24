import { notFound, redirect } from "next/navigation";
import { ProjectWindow } from "@/components/business/project-window";
import { loadProjectWindow, parseRange, personalContextRedirect } from "@/server/project-window";
import { requireOwnerPage } from "@/server/session";
import { parseWindowAction } from "@/domains/business/project-card";

export const metadata = { title: "Projet" };

/**
 * Un projet en page entière (lot 14B) : la même fenêtre que celle ouverte
 * depuis Aujourd'hui, pour une adresse ouverte directement ou partagée.
 */
export default async function ProjectPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ periode?: string; action?: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;
  // Couple, Famille, Amis, Foyer, Vacances (et Perso, Santé, Sport, Homestead) ne sont pas des projets : un ancien lien mène à leur espace.
  const space = await personalContextRedirect(id);
  if (space) redirect(space);
  const query = await searchParams;
  const data = await loadProjectWindow(id, parseRange(query.periode), parseWindowAction(query.action));
  if (!data) notFound();
  return (
    // Style Givre (lot 3B) : plus de grand cadre ; l'en-tête et chaque partie sont leurs propres cartes.
    <section className="project-page" aria-labelledby="pw-title">
      <ProjectWindow data={data} asPage />
    </section>
  );
}
