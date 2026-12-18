import { notFound, redirect } from "next/navigation";
import { ProjectWindow } from "@/components/business/project-window";
import { RouteDialog } from "@/components/route-dialog";
import { loadProjectWindow, parseRange, personalContextRedirect } from "@/server/project-window";
import { requireOwnerPage } from "@/server/session";

/** Un projet ouvert en fenêtre par-dessus la page (lot 14B). */
export default async function ProjectModal({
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
    <RouteDialog labelledBy="pw-title">
      <ProjectWindow data={data} asPage={false} />
    </RouteDialog>
  );
}
