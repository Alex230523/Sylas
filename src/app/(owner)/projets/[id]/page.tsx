import { notFound } from "next/navigation";
import { ProjectWindow } from "@/components/business/project-window";
import { loadProjectWindow, parseRange } from "@/server/project-window";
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
  const data = await loadProjectWindow(id, parseRange((await searchParams).periode));
  if (!data) notFound();
  return (
    <section className="panel" aria-labelledby="pw-title">
      <ProjectWindow data={data} asPage />
    </section>
  );
}
