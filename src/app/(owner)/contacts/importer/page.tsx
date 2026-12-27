import Link from "@/components/link";
import { ImportContacts, PastImports } from "@/components/crm/import-contacts";
import { listImports } from "@/domains/crm/import";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Importer des contacts" };
export const dynamic = "force-dynamic";

/** Importer des contacts depuis un fichier (étape 16D) : aperçu et doublons d'abord, un choix par ligne, puis l'import. */
export default async function ImportContactsPage() {
  await requireOwnerPage();
  const imports = await listImports(getPool());
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / importer
        </p>
        <h1 className="page-title">Importer des contacts</h1>
        <p className="page-intro">
          Depuis Excel, Google Contacts, Outlook ou l&apos;app Contacts du Mac. SYLAS te montre d&apos;abord ce qu&apos;il a compris et qui
          est déjà dans ton carnet.
        </p>
      </div>
      <ImportContacts />
      <PastImports imports={imports} />
    </div>
  );
}
