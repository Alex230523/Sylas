import Link from "@/components/link";
import { formatAgo } from "@/components/format";
import { Empty } from "@/components/hud";
import { ContactProposals } from "@/components/crm/proposals";
import { writableAddressBookFor } from "@/domains/crm/address-books";
import { listContactProposals } from "@/domains/crm/proposals";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Fiches proposées" };

/**
 * Fiches proposées (29/12/2026) : les personnes avec qui Alex échange vraiment (mails dans les deux sens,
 * conversations directes) et qui n'ont pas de fiche. Il coche, corrige les noms, crée ; il peut aussi relier
 * à une fiche qui existe, ou écarter. Rien n'est créé d'office.
 */
export default async function ContactProposalsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [proposals, book] = await Promise.all([listContactProposals(pool, getKeyring()), writableAddressBookFor(pool)]);
  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link className="lnk" href="/contacts">
            ← Contacts
          </Link>
        </p>
        <h1 className="page-title">Fiches proposées</h1>
        <p className="page-intro">
          Les personnes avec qui tu échanges et qui n&apos;ont pas encore de fiche : celles qui t&apos;ont écrit et à qui tu as répondu par
          mail, et tes conversations directes. Coche celles à créer. Rien n&apos;est créé sans toi.
        </p>
      </div>
      {proposals.length === 0 ? (
        <Empty>Personne à proposer : chaque personne avec qui tu échanges a déjà sa fiche, ou tu l&apos;as écartée.</Empty>
      ) : (
        <ContactProposals
          // « il y a 3 j » se calcule ici : le navigateur n'a pas la même horloge que le serveur.
          proposals={proposals.map(({ lastAt, ...p }) => ({ ...p, ago: formatAgo(lastAt) }))}
          icloud={book !== null}
        />
      )}
    </div>
  );
}
