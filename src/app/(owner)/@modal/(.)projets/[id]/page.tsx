import { notFound, redirect } from "next/navigation";
import { ProjectWindow } from "@/components/business/project-window";
import { RouteDialog } from "@/components/route-dialog";
import { loadProjectWindow, parseRange, personalContextRedirect } from "@/server/project-window";
import { requireOwnerPage } from "@/server/session";
import { parseWindowAction } from "@/domains/business/project-card";

/** Un projet ouvert en fenêtre par-dessus la page (lot 14B). */
export default async function ProjectModal({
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
    <RouteDialog labelledBy="pw-title" variant="project">
      <ProjectWindow data={data} asPage={false} />
    </RouteDialog>
  );
}
