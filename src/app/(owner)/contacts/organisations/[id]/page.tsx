import Link from "next/link";
import { notFound } from "next/navigation";
import { formatAgo } from "@/components/format";
import { ContextChip, Empty, Panel } from "@/components/hud";
import { OrganizationForm } from "@/components/crm/person-actions";
import { listContexts } from "@/lib/contexts/contexts";
import { getOrganization } from "@/domains/crm/organizations";
import { listPeople } from "@/domains/crm/people";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Organisation" };

/** Fiche d'une organisation : ses membres (d'après leurs fiches) et ses réglages. */
export default async function OrganizationPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const organization = await getOrganization(pool, id);
  if (!organization) notFound();
  const [members, contexts] = await Promise.all([listPeople(pool, { organizationId: id }), listContexts(pool)]);
  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">CONTACTS</Link> / <Link href="/contacts/organisations">ORGANISATIONS</Link>
        </p>
        <h1 style={{ fontSize: 24, margin: "6px 0 8px" }}>{organization.name}</h1>
        <div className="cluster">
          {organization.contextLabel && <ContextChip label={organization.contextLabel} color={organization.contextColor} />}
          {organization.website && (
            <a href={organization.website} target="_blank" rel="noopener noreferrer">
              Site
            </a>
          )}
          {organization.emailDomain && <span className="chip mono">@{organization.emailDomain}</span>}
        </div>
        {organization.notes && <p style={{ whiteSpace: "pre-wrap", marginTop: 8 }}>{organization.notes}</p>}
      </div>
      <div className="g">
        <Panel id="membres" title="Membres" aside={<b>{members.length}</b>} span={7}>
          {members.length === 0 ? (
            <Empty>Aucune fiche ne porte ce nom d&apos;organisation.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {members.map((m) => (
                <li key={m.id} className="row">
                  <span>
                    <Link href={`/contacts/${m.id}`}>{m.displayName}</Link>
                    {m.jobTitle && <span className="soft"> · {m.jobTitle}</span>}
                  </span>
                  <span className="mono tiny muted">dernier échange {formatAgo(m.lastInteractionAt)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="reglages" title="Réglages" span={5}>
          <OrganizationForm
            organization={{
              id: organization.id,
              website: organization.website,
              emailDomain: organization.emailDomain,
              notes: organization.notes,
              contextId: organization.contextId,
            }}
            contexts={contexts.map((c) => ({ id: c.id, label: c.label }))}
          />
        </Panel>
      </div>
    </div>
  );
}
