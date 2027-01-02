import { AddMenu } from "@/components/add-menu";
import Link from "@/components/link";
import { Avatar, ContextChip, Empty, LinkButton, TabLinks, Tag } from "@/components/hud";
import { NewOrganizationForm } from "@/components/crm/person-actions";
import { listContexts } from "@/lib/contexts/contexts";
import { listOrganizations } from "@/domains/crm/organizations";
import { followedOrganizations } from "@/domains/crm/identities";
import { ORGANIZATION_RELATION_LABELS } from "@/domains/crm/organization-view";
import { ORGANIZATION_KIND_INFO } from "@/domains/crm/catalog";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Organisations" };

/**
 * Annuaire des organisations (Communication V7, étape 04, C7) : par défaut, celles qui sont reliées à au moins un
 * projet existant — entreprises, ASBL, institutions… Un employeur seul ou un nom lu dans une signature n'y entre
 * pas ; « Toutes » garde la liste complète, nées des fiches de contact.
 */
export default async function OrganizationsPage({ searchParams }: { searchParams: Promise<{ vue?: string }> }) {
  await requireOwnerPage();
  const all = (await searchParams).vue === "toutes";
  const pool = getPool();
  const [organizations, followed, contexts] = await Promise.all([listOrganizations(pool), followedOrganizations(pool), listContexts(pool)]);
  const label = new Map(contexts.map((c) => [c.id, c]));
  const members = new Map(organizations.map((o) => [o.id, o.memberCount]));
  const kinds = new Map(organizations.map((o) => [o.id, o.kind ? ORGANIZATION_KIND_INFO[o.kind].label : null]));
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <p className="mono tiny muted">
            <Link href="/contacts">Contacts</Link> / organisations
          </p>
          <h1 className="page-title">Organisations</h1>
          <p className="page-intro">
            Les organisations suivies sont reliées à un de tes projets. Une personne rejoint une organisation dès que sa fiche en porte le
            nom ; le nom vient donc des fiches.
          </p>
        </div>
        <div className="cluster">
          <LinkButton href="/contacts" icon="back">
            Personnes
          </LinkButton>
          <AddMenu
            entries={[
              { id: "ajouter", label: "Créer une organisation", title: "Créer une organisation", content: <NewOrganizationForm /> },
            ]}
          />
        </div>
      </div>
      <TabLinks
        label="Vues des organisations"
        tabs={[
          { href: "/contacts/organisations", label: "Suivies", current: !all, count: followed.length },
          { href: "/contacts/organisations?vue=toutes", label: "Toutes", current: all, count: organizations.length },
        ]}
      />
      <section className="panel" aria-labelledby="liste-organisations">
        <h2 id="liste-organisations" className="lbl">
          <span>{all ? "Toutes les organisations" : "Organisations suivies"}</span>
          <span>{all ? organizations.length : followed.length}</span>
        </h2>
        {all ? (
          organizations.length === 0 ? (
            <Empty>Aucune organisation pour l&apos;instant.</Empty>
          ) : (
            <ul className="list">
              {organizations.map((o) => (
                <li key={o.id} className="row">
                  <span>
                    <Link href={`/contacts/organisations/${o.id}`}>{o.name}</Link>
                    <span className="mono tiny muted">
                      {" "}
                      · {o.kind ? `${ORGANIZATION_KIND_INFO[o.kind].label} · ` : ""}
                      {o.memberCount} membre(s)
                    </span>
                  </span>
                  {o.contextLabel && <ContextChip label={o.contextLabel} color={o.contextColor} />}
                </li>
              ))}
            </ul>
          )
        ) : followed.length === 0 ? (
          <Empty>
            Aucune organisation reliée à un projet. Ouvre une organisation (vue « Toutes ») et relie-la à un projet : sponsor, partenaire,
            organisme subsidiant…
          </Empty>
        ) : (
          <ul className="org-grid">
            {followed.map((o) => (
              <li key={o.id} className="person-card">
                <div className="person-card-head">
                  <Avatar name={o.name} size={44} />
                  <div className="person-card-id">
                    <Link href={`/contacts/organisations/${o.id}`} className="person-card-link">
                      {o.name}
                    </Link>
                    <p className="tiny muted">
                      {kinds.get(o.id) ? `${kinds.get(o.id)} · ` : ""}
                      {members.get(o.id) ?? 0} personne(s)
                    </p>
                  </div>
                </div>
                <div className="cluster person-card-body">
                  {o.projects.map((p) => (
                    <Tag key={`${p.contextId}-${p.relation}`} kind="project" color={label.get(p.contextId)?.color}>
                      {label.get(p.contextId)?.label ?? p.contextId} ·{" "}
                      {ORGANIZATION_RELATION_LABELS[p.relation as keyof typeof ORGANIZATION_RELATION_LABELS] ?? p.relation}
                    </Tag>
                  ))}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
