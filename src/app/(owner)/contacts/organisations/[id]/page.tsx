import { DialogButton } from "@/components/add-menu";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { formatAgo } from "@/components/format";
import { Avatar, ContextChip, Empty, Panel, TabLinks, Tag } from "@/components/hud";
import { OrganizationForm } from "@/components/crm/person-actions";
import { OrganizationProjectForm } from "@/components/crm/organization-project-form";
import { OrganizationPersonForm, OrganizationProfileForm, RemoveOrganizationRole } from "@/components/crm/organization-profile";
import { ORGANIZATION_KIND_INFO } from "@/domains/crm/catalog";
import { listContexts } from "@/lib/contexts/contexts";
import { projectContexts } from "@/lib/contexts/projects";
import { listLinks } from "@/lib/items/links";
import { getOrganization } from "@/domains/crm/organizations";
import { listPeople } from "@/domains/crm/people";
import { listAffiliations } from "@/domains/crm/identities";
import { ORGANIZATION_RELATION_LABELS, organizationLinks, organizationProjects } from "@/domains/crm/organization-view";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Organisation" };

const TABS = {
  apercu: "Aperçu",
  personnes: "Personnes",
  activite: "Activité",
  sites: "Sites",
  finances: "Finances publiques",
  liens: "Liens",
  documents: "Documents",
} as const;
type Tab = keyof typeof TABS;

/**
 * Fiche d'une organisation (lot 3 ; Communication V7, étape 04, C7) : bandeau, projets concernés, personnes,
 * liens et documents. Les finances publiques ne s'affichent qu'une fois l'identité légale vérifiée : aucun
 * chiffre n'est promis ni deviné.
 */
export default async function OrganizationPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ onglet?: string }>;
}) {
  await requireOwnerPage();
  const { id } = await params;
  const query = await searchParams;
  const tab: Tab = query.onglet && query.onglet in TABS ? (query.onglet as Tab) : "apercu";
  const pool = getPool();
  const organization = await getOrganization(pool, id);
  if (!organization) notFound();
  const [members, contexts, projects, links, affiliations, items] = await Promise.all([
    listPeople(pool, { organizationId: id }),
    listContexts(pool),
    organizationProjects(pool, id),
    organizationLinks(pool, id),
    listAffiliations(pool, { organizationId: id }),
    listLinks(pool, id),
  ]);
  const current = projects.filter((p) => !p.endedOn);
  const documents = items.filter((l) => l.item.kind === "document" && !l.item.archived);
  const recent = [...members]
    .filter((m) => m.lastInteractionAt)
    .sort((a, b) => b.lastInteractionAt!.getTime() - a.lastInteractionAt!.getTime());
  const relation = (r: string) => ORGANIZATION_RELATION_LABELS[r as keyof typeof ORGANIZATION_RELATION_LABELS] ?? r;
  const href = (t: Tab) => `/contacts/organisations/${id}${t === "apercu" ? "" : `?onglet=${t}`}`;

  const people = (
    <Panel id="membres" title="Personnes" aside={<b>{members.length}</b>}>
      {members.length === 0 ? (
        <Empty>Aucune fiche ne porte ce nom d&apos;organisation.</Empty>
      ) : (
        <ul className="list" style={{ gap: 6 }}>
          {(tab === "personnes" ? members : members.slice(0, 6)).map((m) => (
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
      {tab === "personnes" && affiliations.length > 0 && (
        <>
          <p className="lbl tiny" style={{ marginTop: 12 }}>
            Affiliations datées
          </p>
          <ul className="list" style={{ gap: 6 }}>
            {affiliations.map((a) => (
              <li key={a.id} className="row">
                <span>
                  <Link href={`/contacts/${a.personId}`}>{a.person}</Link>
                  {a.role && <span className="soft"> · {a.role}</span>}
                </span>
                <span className="tiny muted">
                  {a.status === "current" ? "en cours" : a.status === "past" ? "ancienne" : "non confirmée"}
                  {a.startedOn ? ` · depuis ${a.startedOn}` : ""}
                  {a.endedOn ? ` · jusqu'au ${a.endedOn}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </>
      )}
    </Panel>
  );

  // Le profil suit le type choisi : ses champs remplis, puis les personnes qui y tiennent un rôle.
  const kind = organization.kind ? ORGANIZATION_KIND_INFO[organization.kind] : null;
  const filled = (kind?.fields ?? []).filter((f) => organization.profile[f.key]);
  const groups = [...new Set(filled.map((f) => f.group ?? ""))];
  const holders = affiliations.filter((a) => a.status !== "past" && a.role);
  const profile = (
    <Panel id="profil" title={kind ? `Profil · ${kind.label}` : "Profil"}>
      {!kind ? (
        <Empty>Choisis un type (club adverse, sponsor, fournisseur…) : la page propose alors les champs utiles.</Empty>
      ) : filled.length === 0 ? (
        <Empty>Aucun champ rempli pour l&apos;instant.</Empty>
      ) : (
        groups.map((g) => (
          <div key={g} className="org-profile-group">
            {g && <p className="lbl tiny">{g}</p>}
            <dl className="facts">
              {filled
                .filter((f) => (f.group ?? "") === g)
                .map((f) => (
                  <div key={f.key} style={{ display: "contents" }}>
                    <dt>{f.label}</dt>
                    <dd>{organization.profile[f.key]}</dd>
                  </div>
                ))}
            </dl>
          </div>
        ))
      )}
      {kind && (
        <div className="org-profile-group">
          <p className="lbl tiny">{kind.peopleTitle}</p>
          {holders.length === 0 ? (
            <p className="tiny muted">Personne pour l&apos;instant.</p>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {holders.map((a) => (
                <li key={a.id} className="row">
                  <span>
                    <span className="soft">{a.role} · </span>
                    <Link href={`/contacts/${a.personId}`}>{a.person}</Link>
                  </span>
                  <RemoveOrganizationRole organizationId={id} id={a.id} name={a.person} />
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      <div className="cluster" style={{ marginTop: 12 }}>
        <DialogButton
          label={kind ? "Modifier le profil" : "Choisir un type"}
          title="Profil de l'organisation"
          subtitle={organization.name}
          wide
        >
          <OrganizationProfileForm organization={{ id, kind: organization.kind, profile: organization.profile }} />
        </DialogButton>
        {kind && (
          <DialogButton label="Ajouter une personne" title={kind.peopleTitle} subtitle={organization.name}>
            <OrganizationPersonForm organizationId={id} roles={kind.roles} />
          </DialogButton>
        )}
      </div>
    </Panel>
  );

  const projectsPanel = (
    <Panel id="projets" title="Avec mes projets" aside={<b>{current.length}</b>}>
      {projects.length === 0 ? (
        <Empty>Reliée à aucun projet : elle n&apos;apparaît pas parmi les organisations suivies.</Empty>
      ) : (
        <ul className="list" style={{ gap: 6 }}>
          {projects.map((p) => (
            <li key={p.id} className="row">
              <span>
                <Tag kind="project" color={p.contextColor}>
                  {p.contextLabel}
                </Tag>{" "}
                {relation(p.relation)}
                {p.contact && (
                  <span className="soft">
                    {" "}
                    · interlocuteur <Link href={`/contacts/${p.contact.id}`}>{p.contact.name}</Link>
                  </span>
                )}
              </span>
              <span className="tiny muted">
                {p.endedOn ? `terminé le ${p.endedOn}` : p.startedOn ? `depuis ${p.startedOn}` : "en cours"}
              </span>
            </li>
          ))}
        </ul>
      )}
      <div style={{ marginTop: 12 }}>
        <DialogButton label="Relier à un projet" title="Relier à un projet" subtitle={organization.name} wide>
          <OrganizationProjectForm
            organizationId={id}
            projects={projectContexts(contexts.filter((c) => !c.archived_at)).map((c) => ({ id: c.id, label: c.label }))}
          />
        </DialogButton>
      </div>
    </Panel>
  );

  const finances = (
    <Panel id="finances" title="Finances publiques">
      <Empty>
        Identité légale non vérifiée : aucune donnée publique n&apos;est affichée. Les comptes publiés (chiffre d&apos;affaires, résultat,
        total du bilan, effectif) ne viendront que d&apos;une source officielle vérifiée, avec exercice, date de dépôt et lien.
      </Empty>
    </Panel>
  );

  const content: Record<Tab, React.ReactNode> = {
    apercu: (
      <div className="org-overview">
        <div className="stack">
          {profile}
          <Panel id="resume" title="Résumé">
            {organization.notes ? (
              <p style={{ whiteSpace: "pre-wrap" }}>{organization.notes}</p>
            ) : (
              <Empty>Aucune note sur cette organisation.</Empty>
            )}
          </Panel>
          {people}
        </div>
        <div className="stack">
          {projectsPanel}
          {finances}
        </div>
      </div>
    ),
    personnes: people,
    activite: (
      <Panel id="activite" title="Activité">
        {recent.length === 0 ? (
          <Empty>Aucun échange connu avec ses personnes.</Empty>
        ) : (
          <ul className="list" style={{ gap: 6 }}>
            {recent.slice(0, 20).map((m) => (
              <li key={m.id} className="row">
                <Link href={`/contacts/${m.id}?onglet=activite`}>{m.displayName}</Link>
                <span className="mono tiny muted">dernier échange {formatAgo(m.lastInteractionAt)}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    ),
    sites: (
      <Panel id="sites" title="Sites">
        {organization.website || organization.emailDomain ? (
          <ul className="list" style={{ gap: 6 }}>
            {organization.website && (
              <li>
                <a href={organization.website} target="_blank" rel="noopener noreferrer">
                  {organization.website}
                </a>
              </li>
            )}
            {organization.emailDomain && <li className="mono">@{organization.emailDomain}</li>}
          </ul>
        ) : (
          <Empty>Aucun site ni domaine renseigné.</Empty>
        )}
      </Panel>
    ),
    finances,
    liens: (
      <Panel id="liens" title="Liens avec d'autres organisations" aside={<b>{links.length}</b>}>
        {links.length === 0 ? (
          <Empty>Aucun lien enregistré. Un collaborateur commun n&apos;établit jamais un lien entre deux organisations.</Empty>
        ) : (
          <ul className="list" style={{ gap: 6 }}>
            {links.map((l) => (
              <li key={l.id} className="row">
                <span>
                  {l.role} <Link href={`/contacts/organisations/${l.other.id}`}>{l.other.name}</Link>
                  {l.evidence && <span className="soft"> · {l.evidence}</span>}
                </span>
                <span className="tiny muted">{l.endedOn ? `jusqu'au ${l.endedOn}` : l.startedOn ? `depuis ${l.startedOn}` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    ),
    documents: (
      <Panel id="documents" title="Documents" aside={<b>{documents.length}</b>}>
        {documents.length === 0 ? (
          <Empty>Aucun document relié.</Empty>
        ) : (
          <ul className="list" style={{ gap: 6 }}>
            {documents.map((d) => (
              <li key={d.linkId}>
                <Link href={`/elements/${d.item.id}`}>{d.item.title}</Link>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    ),
  };

  return (
    <div className="stack">
      <div className="person-header">
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / <Link href="/contacts/organisations">Organisations</Link>
        </p>
        <div className="person-identity">
          <Avatar name={organization.name} size={56} />
          <div>
            <h1 className="person-name">{organization.name}</h1>
            <div className="cluster">
              {kind && <Tag>{kind.label}</Tag>}
              {current.map((p) => (
                <Tag key={p.id} kind="project" color={p.contextColor}>
                  {p.contextLabel} · {relation(p.relation)}
                </Tag>
              ))}
              {organization.contextLabel && <ContextChip label={organization.contextLabel} color={organization.contextColor} />}
              {organization.website && (
                <a href={organization.website} target="_blank" rel="noopener noreferrer">
                  Site
                </a>
              )}
              {organization.emailDomain && <span className="chip mono">@{organization.emailDomain}</span>}
            </div>
          </div>
        </div>
      </div>
      <TabLinks
        label="Onglets de l'organisation"
        tabs={(Object.keys(TABS) as Tab[]).map((t) => ({ href: href(t), label: TABS[t], current: t === tab }))}
      />
      {content[tab]}
      <details className="panel">
        <summary className="lbl" style={{ cursor: "pointer" }}>
          <span>Réglages</span>
        </summary>
        <div style={{ marginTop: 12 }}>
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
        </div>
      </details>
    </div>
  );
}
