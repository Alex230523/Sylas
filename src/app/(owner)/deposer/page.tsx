import Link from "@/components/link";
import { DropDocument, DropText } from "@/components/drop/drop-zone";
import { getAiSettings } from "@/ai/settings";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Déposer" };

/**
 * Déposer (17 décembre 2026) : la porte d'entrée de ce qu'Alex a en vrac.
 * Un texte (une liste de choses à faire, de pays, d'idées) ou un document
 * (un contrat, une facture). Claude lit sans outil ; SYLAS propose, Alex
 * valide.
 */
export default async function DropPage() {
  await requireOwnerPage();
  const { readIdentityDocuments } = await getAiSettings(getPool());
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Déposer</h1>
        <p className="page-intro">
          Colle ce que tu as en vrac, ou dépose un document : SYLAS le range et te propose la suite, à valider dans{" "}
          <Link href="/assistant#propositions">À valider</Link>.
        </p>
      </div>
      <div className="g">
        <section className="panel" aria-labelledby="t-texte" style={{ gridColumn: "span 6" }}>
          <h2 id="t-texte" className="lbl">
            <span>Un texte</span>
          </h2>
          <DropText />
        </section>
        <section className="panel" aria-labelledby="t-document" style={{ gridColumn: "span 6" }}>
          <h2 id="t-document" className="lbl">
            <span>Un document</span>
          </h2>
          <DropDocument readIdentity={readIdentityDocuments} />
        </section>
      </div>
    </div>
  );
}
