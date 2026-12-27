"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { introductionText } from "@/domains/crm/introduction";
import type { KnownPath, PathNode } from "@/domains/crm/paths";
import { NodePicker, type PickedNode } from "./node-picker";
import styles from "./paths.module.css";

const ME: PickedNode = { id: "moi", kind: "me", label: "Toi" };

/** Choisir les deux extrémités d'un trajet : deux personnes, ou une personne et une organisation. */
export function PathForm({ from, to }: { from: PickedNode | null; to: PickedNode | null }) {
  const router = useRouter();
  const [a, setA] = useState<PickedNode | null>(from ?? ME);
  const [b, setB] = useState<PickedNode | null>(to);
  const twoOrganizations = a?.kind === "organization" && b?.kind === "organization";
  return (
    <form
      className="stack"
      aria-label="Chercher un chemin"
      onSubmit={(e) => {
        e.preventDefault();
        if (a && b) router.push(`/contacts/reseau/chemins?de=${a.id}&vers=${b.id}`);
      }}
    >
      <div className="form-grid">
        <div className="stack" style={{ gap: 6 }}>
          <NodePicker label="Départ" value={a} onChange={setA} exclude={b?.id} />
          {a?.id !== "moi" && (
            <div>
              <button type="button" className="btn small" onClick={() => setA(ME)}>
                Partir de moi
              </button>
            </div>
          )}
        </div>
        <NodePicker label="Arrivée" value={b} onChange={setB} exclude={a?.id} />
      </div>
      {twoOrganizations && <p className="tiny muted">Choisis au moins une personne : un trajet ne relie pas deux organisations.</p>}
      <div>
        <button type="submit" className="btn small primary" disabled={!a || !b || a.id === b.id || twoOrganizations}>
          Chercher
        </button>
      </div>
    </form>
  );
}

function NodeName({ node }: { node: PathNode }) {
  if (node.kind === "person") return <Link href={`/contacts/${node.id}`}>{node.label}</Link>;
  if (node.kind === "organization") return <Link href={`/contacts/organisations/${node.id}`}>{node.label}</Link>;
  if (node.kind === "mention") return <Link href={`/contacts/arbre/${node.id}`}>{node.label}</Link>;
  return <b>{node.label}</b>;
}

/** Les chemins trouvés. Survoler ou viser au clavier un trajet le met en avant et atténue les autres. */
export function PathList({ paths, nodes }: { paths: KnownPath[]; nodes: Record<string, PathNode> }) {
  const [active, setActive] = useState<number | null>(null);
  return (
    <ol className={styles.paths}>
      {paths.map((path, i) => (
        <li
          key={path.nodes.join(">")}
          className={styles.path}
          data-active={active === i || undefined}
          data-dim={(active !== null && active !== i) || undefined}
          onPointerEnter={() => setActive(i)}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive(i)}
          onBlur={() => setActive(null)}
        >
          <h3 className={styles.title}>
            {path.edges.length === 1 ? "Lien direct" : `${path.edges.length} étapes`}
            <span className="tiny muted">
              {" "}
              ·{" "}
              {path.viaOrganization
                ? "par une organisation commune : ça ne dit pas qu'ils se connaissent"
                : "par des personnes qui se connaissent"}
              {path.edges.some((e) => e.ended) ? " · avec un lien terminé" : ""}
            </span>
          </h3>
          <ol className={styles.steps}>
            {path.nodes.map((id, n) => {
              const edge = path.edges[n];
              return (
                <li key={id}>
                  <NodeName node={nodes[id]!} />
                  {edge && (
                    <p className={styles.edge} data-ended={edge.ended || undefined} data-via={edge.via}>
                      <span>{edge.text}</span>
                      <span className="tiny muted">
                        {edge.detail}
                        {edge.ended ? " · terminé" : ""}
                      </span>
                    </p>
                  )}
                </li>
              );
            })}
          </ol>
          <Introduction path={path} nodes={nodes} />
        </li>
      ))}
    </ol>
  );
}

/** Une demande de présentation, préparée seulement au clic : un texte à relire et à envoyer soi-même. */
function Introduction({ path, nodes }: { path: KnownPath; nodes: Record<string, PathNode> }) {
  const [text, setText] = useState<string | null>(null);
  const [copied, setCopied] = useState("");
  const intermediary = nodes[path.nodes[1] ?? ""];
  const target = nodes[path.nodes[2] ?? ""];
  // Seulement depuis toi, par quelqu'un que tu connais et qui connaît la personne suivante.
  if (path.nodes[0] !== "moi" || intermediary?.kind !== "person" || !target || path.edges[1]?.via !== "lien") return null;
  if (text === null)
    return (
      <div>
        <button type="button" className="btn small" onClick={() => setText(introductionText(intermediary.label, target.label))}>
          Préparer une demande de présentation<span className="sr"> par {intermediary.label}</span>
        </button>
      </div>
    );
  return (
    <div className="stack" style={{ gap: 6 }}>
      <label className="field">
        <span>Demande à {intermediary.label} (rien n&apos;est envoyé)</span>
        <textarea className="input textarea" rows={8} value={text} onChange={(e) => setText(e.target.value)} />
      </label>
      <div className="cluster">
        <button
          type="button"
          className="btn small"
          onClick={() =>
            navigator.clipboard.writeText(text).then(
              () => setCopied("Texte copié."),
              () => setCopied("Copie impossible : sélectionne le texte."),
            )
          }
        >
          Copier
        </button>
        <Link className="btn small" href={`/messages?contact=${intermediary.id}`}>
          Ouvrir ses messages
        </Link>
        <button type="button" className="btn small" onClick={() => setText(null)}>
          Abandonner
        </button>
        <span role="status" className="tiny muted">
          {copied}
        </span>
      </div>
    </div>
  );
}
