import { AddMenu } from "@/components/add-menu";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { LinkActions, LinkForm } from "@/components/crm/link-editor";
import styles from "@/components/crm/paths.module.css";
import { Empty, Panel } from "@/components/hud";
import { familyTree, generationLabel, type FamilyEdge, type FamilyNode } from "@/domains/crm/family";
import { listRelationTypes } from "@/domains/crm/identities";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Arbre généalogique" };
export const dynamic = "force-dynamic";

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function line(e: FamilyEdge, a: FamilyNode, b: FamilyNode): string {
  // Même rangée : un arc sous les cartes intermédiaires ; sinon un coude entre les deux générations.
  if (a.y === b.y)
    return Math.abs(a.x - b.x) <= 180 ? `M${a.x} ${a.y}H${b.x}` : `M${a.x} ${a.y}C${a.x} ${a.y + 70} ${b.x} ${b.y + 70} ${b.x} ${b.y}`;
  const middle = (a.y + b.y) / 2;
  return `M${a.x} ${a.y}V${middle}H${b.x}V${b.y}`;
}

/** Communication V7, étape 09C (C11) : la famille déclarée d'une fiche ou d'une mention, génération par génération. */
export default async function FamilyPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  if (!UUID.test(id)) notFound();
  const [tree, types] = await Promise.all([familyTree(getPool(), id), listRelationTypes(getPool())]);
  if (!tree) notFound();
  const byId = new Map(tree.nodes.map((n) => [n.id, n]));
  const root = byId.get(id)!;
  const generations = [...new Set(tree.nodes.map((n) => n.generation))];
  const familyTypes = types.filter((t) => t.family === "famille" || t.id === "partenaire-vie");
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <p className="mono tiny muted">
            <Link href="/contacts">Contacts</Link> /{" "}
            {root.kind === "person" ? <Link href={`/contacts/${id}?fiche=relationnelle`}>{root.label}</Link> : root.label} / arbre
          </p>
          <h1 className="page-title">Arbre généalogique : {root.label}</h1>
          <p className="page-intro">
            Seulement les liens déclarés. Un couple n&apos;indique jamais qui sont les parents d&apos;un enfant, et une date inconnue reste
            inconnue. Touche une personne pour centrer l&apos;arbre sur elle.
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter-proche",
              label: "Ajouter un proche",
              title: `Ajouter un proche de ${root.label}`,
              wide: true,
              content: (
                <LinkForm
                  of={root.kind === "person" ? { personId: id } : { mentionId: id }}
                  name={root.label}
                  types={familyTypes.map((t) => ({ id: t.id, label: t.label }))}
                />
              ),
            },
          ]}
        />
      </div>
      {tree.edges.length === 0 ? (
        <Empty>Aucun lien de famille déclaré pour {root.label}.</Empty>
      ) : (
        <>
          <div className={styles.tree} role="region" aria-label={`Arbre de ${root.label}`} tabIndex={0}>
            <div className={styles.canvas} style={{ width: tree.width, height: tree.height }}>
              <svg className={styles.lines} width={tree.width} height={tree.height} aria-hidden="true">
                {tree.edges.map((e) => (
                  <path
                    key={e.id}
                    className={styles.line}
                    data-kind={e.kind}
                    data-ended={e.ended || undefined}
                    d={line(e, byId.get(e.a)!, byId.get(e.b)!)}
                  />
                ))}
              </svg>
              {tree.nodes.map((n) => (
                <Link
                  key={n.id}
                  className={styles.node}
                  href={`/contacts/arbre/${n.id}`}
                  data-kind={n.kind}
                  data-root={n.id === id || undefined}
                  aria-current={n.id === id ? "page" : undefined}
                  style={{ left: n.x, top: n.y }}
                >
                  <span>{n.label}</span>
                  {n.birthYear && <span className="tiny muted">né(e) en {n.birthYear}</span>}
                  {n.kind === "mention" && <span className="tiny muted">sans fiche</span>}
                </Link>
              ))}
            </div>
          </div>
          <p className="tiny muted">
            Trait plein : filiation. Trait épais : union ; en tirets, union passée. Pointillés : fratrie, cousins, oncles et tantes. Les
            parents d&apos;un conjoint se voient en centrant l&apos;arbre sur lui.
            {tree.truncated && " L'arbre est coupé à 80 personnes et 4 générations : centre-le sur quelqu'un pour voir la suite."}
          </p>
          <Panel id="generations" title="La famille en liste" aside={<b>{tree.nodes.length}</b>} span={12}>
            <div className="stack">
              {generations.map((g) => (
                <section key={g} aria-labelledby={`generation-${g}`}>
                  <h3 id={`generation-${g}`} className="lbl tiny">
                    {generationLabel(g)}
                  </h3>
                  <ul className="cluster" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                    {tree.nodes
                      .filter((n) => n.generation === g)
                      .map((n) => (
                        <li key={n.id}>
                          <Link href={n.kind === "person" ? `/contacts/${n.id}?fiche=relationnelle` : `/contacts/arbre/${n.id}`}>
                            {n.label}
                          </Link>
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
              <section aria-labelledby="liens-famille">
                <h3 id="liens-famille" className="lbl tiny">
                  Liens
                </h3>
                <ul className="list" style={{ gap: 6 }}>
                  {tree.edges.map((e) => (
                    <li key={e.id} className="row">
                      <span>
                        {e.text}
                        <span className="tiny muted">
                          {e.kind === "union" ? (e.ended ? " · union passée" : " · union actuelle") : ""}
                          {e.detail ? ` · ${e.detail}` : ""}
                        </span>
                      </span>
                      <LinkActions
                        id={e.id}
                        other={`${byId.get(e.a)!.label} et ${byId.get(e.b)!.label}`}
                        suggested={false}
                        ended={e.ended}
                        endable={e.kind === "union"}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            </div>
          </Panel>
        </>
      )}
    </div>
  );
}
