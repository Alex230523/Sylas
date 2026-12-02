import Link from "next/link";
import { ContextChip, Empty } from "@/components/hud";
import { NewOrganizationForm } from "@/components/crm/person-actions";
import { listOrganizations } from "@/domains/crm/organizations";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Organisations" };

/**
 * Organisations du CRM : nées des fiches de contact (champ « organisation »)
 * ou créées ici ; chacune liste ses membres.
 */
export default async function OrganizationsPage() {
  await requireOwnerPage();
  const organizations = await listOrganizations(getPool());
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">CONTACTS</Link> / ORGANISATIONS
        </p>
        <h1 className="page-title">Organisations</h1>
        <p className="page-intro">
          Une personne rejoint une organisation dès que sa fiche en porte le nom. Le nom vient donc des fiches : pour le changer, change-le
          dans les fiches.
        </p>
      </div>
      <section className="panel" aria-labelledby="liste-organisations">
        <h2 id="liste-organisations" className="lbl">
          <span>◢ Organisations</span>
          <span>{organizations.length}</span>
        </h2>
        {organizations.length === 0 ? (
          <Empty>Aucune organisation pour l&apos;instant.</Empty>
        ) : (
          <ul className="list">
            {organizations.map((o) => (
              <li key={o.id} className="row">
                <span>
                  <Link href={`/contacts/organisations/${o.id}`}>{o.name}</Link>
                  <span className="mono tiny muted"> · {o.memberCount} membre(s)</span>
                </span>
                {o.contextLabel && <ContextChip label={o.contextLabel} color={o.contextColor} />}
              </li>
            ))}
          </ul>
        )}
      </section>
      <section className="panel" aria-label="Créer une organisation">
        <NewOrganizationForm />
      </section>
    </div>
  );
}
