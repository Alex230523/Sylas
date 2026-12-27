import Link from "@/components/link";
import { PathForm, PathList } from "@/components/crm/path-finder";
import { Empty, Panel } from "@/components/hud";
import { findPaths, ME, pathGraph, pathNode } from "@/domains/crm/paths";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Qui connaît qui" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Communication V7, étape 09C (C11) : les chemins connus entre deux personnes, ou une personne et une organisation.
 * Seulement des liens validés ; une organisation commune est dite telle quelle, jamais prise pour une connaissance.
 */
export default async function PathsPage({ searchParams }: { searchParams: Promise<{ de?: string | string[]; vers?: string | string[] }> }) {
  await requireOwnerPage();
  const params = await searchParams;
  const read = (value: string | string[] | undefined) =>
    typeof value === "string" && (value === ME || UUID.test(value)) ? pathNode(getPool(), value) : Promise.resolve(null);
  const [from, to] = await Promise.all([read(params.de), read(params.vers)]);
  const comparable = from && to && !(from.kind === "organization" && to.kind === "organization");
  const graph = comparable ? await pathGraph(getPool()) : null;
  const paths = graph && from && to ? findPaths(graph.edges, from.id, to.id) : [];
  const used = Object.fromEntries(paths.flatMap((p) => p.nodes).map((id) => [id, graph!.nodes.get(id)!]));
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / <Link href="/contacts/reseau">réseau</Link> / qui connaît qui
        </p>
        <h1 className="page-title">Qui connaît qui</h1>
        <p className="page-intro">
          Les chemins connus entre deux personnes, ou entre une personne et une organisation. Seuls les liens que tu as déclarés ou validés
          comptent.
        </p>
      </div>
      <Panel id="chercher-chemin" title="Entre qui et qui ?" span={12}>
        <PathForm key={`${from?.id}-${to?.id}`} from={from} to={to} />
      </Panel>
      {comparable && (
        <Panel id="chemins" title={`${from.label} → ${to.label}`} aside={<b>{paths.length}</b>} span={12}>
          {paths.length === 0 ? <Empty>Aucun chemin connu.</Empty> : <PathList key={`${from.id}-${to.id}`} paths={paths} nodes={used} />}
        </Panel>
      )}
    </div>
  );
}
