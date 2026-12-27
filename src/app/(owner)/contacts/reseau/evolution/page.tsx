import Link from "@/components/link";
import { NetworkEvolution } from "@/components/crm/network-evolution";
import { Empty } from "@/components/hud";
import { networkEvolution } from "@/domains/crm/evolution";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Évolution du réseau" };
export const dynamic = "force-dynamic";

/** Communication V7, étape 09D (C11) : le réseau à une date passée, à partir des seuls faits datés. */
export default async function EvolutionPage() {
  await requireOwnerPage();
  const evolution = await networkEvolution(getPool());
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / <Link href="/contacts/reseau">réseau</Link> / évolution
        </p>
        <h1 className="page-title">Évolution du réseau</h1>
        <p className="page-intro">
          Seulement ce qui a une date : rencontres, échanges, rôles et liens. Une première trace n&apos;est pas une première rencontre, et
          la date d&apos;import de ton carnet ne compte jamais.
        </p>
      </div>
      {evolution.facts.length === 0 && evolution.undated.length === 0 ? (
        <Empty>Aucun fait daté dans ton carnet pour l&apos;instant.</Empty>
      ) : (
        <NetworkEvolution evolution={evolution} />
      )}
    </div>
  );
}
