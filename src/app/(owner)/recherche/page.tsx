import Link from "@/components/link";
import { UniversalSearch } from "@/components/search/universal-search";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";
import { localDate } from "@/lib/time";
import { interpret } from "@/domains/search/interpret";
import { runSearch } from "@/domains/search/universal";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Rechercher" };

/**
 * Recherche universelle (Communication V7, 12.3 et C3) : une question ou des mots, dans les Mails, les Messages, les
 * Contacts et les Documents. La question devient des filtres visibles et modifiables ; la réponse renvoie à chaque
 * élément exact. Sans IA, en lecture seule.
 */
export default async function SearchPage({ searchParams }: { searchParams: Promise<{ q?: string }> }) {
  await requireOwnerPage();
  const { q } = await searchParams;
  const question = typeof q === "string" ? q.trim().slice(0, 300) : "";
  const pool = getPool();
  const contexts = (await listContexts(pool)).filter(isProjectContext).map((c) => ({ id: c.id, label: c.label }));
  // Une adresse /recherche?q=… (palette, annuaire, retour arrière) arrive avec sa réponse déjà calculée.
  const initial = question ? await runSearch(pool, getKeyring(), interpret(question, localDate(), contexts), contexts) : null;
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Rechercher</h1>
        <p className="page-intro">
          Pose une question (« factures de ce trimestre au-dessus de 500 € ») ou tape des mots. Chaque filtre compris se retire ou se
          change.
        </p>
        <p className="tiny">
          <Link href="/recherche/fichiers">Chercher un fichier dans les mails, les messages et les documents</Link>
        </p>
      </div>
      <UniversalSearch initialQuery={question} initial={initial} />
    </div>
  );
}
