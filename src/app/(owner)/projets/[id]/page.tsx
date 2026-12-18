import { notFound, redirect } from "next/navigation";
import { ProjectWindow } from "@/components/business/project-window";
import { loadProjectWindow, parseRange, personalContextRedirect } from "@/server/project-window";
import { requireOwnerPage } from "@/server/session";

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
  searchParams: Promise<{ periode?: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;
  // Couple, Famille, Amis, Foyer, Vacances (et Perso, Santé, Sport, Homestead) ne sont pas des projets : un ancien lien mène à leur espace.
  const space = await personalContextRedirect(id);
  if (space) redirect(space);
  const data = await loadProjectWindow(id, parseRange((await searchParams).periode));
  if (!data) notFound();
  return (
    <section className="panel" aria-labelledby="pw-title">
      <ProjectWindow data={data} asPage />
    </section>
  );
}
