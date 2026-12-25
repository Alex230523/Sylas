"use client";

import { useEffect, useState } from "react";
import type { ProjectProposal } from "@/domains/messages/project-rules";
import { api } from "../use-api";
import { Feedback, useAction } from "../use-action";
import styles from "./inbox.module.css";

/** « Associer cette conversation à… » (V7 MSG5, étape 15B) : une ligne discrète, avec son motif et sa portée. */
export function ThreadAssociation({ threadId }: { threadId: string }) {
  const [projects, setProjects] = useState<ProjectProposal[]>([]);
  const { busy, error, run } = useAction();
  useEffect(() => {
    let live = true;
    api<{ projects: ProjectProposal[] }>(`/api/messages/fils/${threadId}/association`)
      .then((r) => live && setProjects(r.projects))
      // Une proposition est facultative : sans elle, la conversation se lit pareil.
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [threadId]);
  if (!projects.length) return null;
  const answer = (projectId: string, accept: boolean) =>
    run(async () => {
      await api("/api/messages/fils/association", { body: { threadId, projectId, accept } });
      setProjects((list) => (accept ? [] : list.filter((p) => p.id !== projectId)));
    });
  return (
    <section className={styles.association} aria-label="Associer à un projet">
      <p className="tiny">
        Associer cette conversation à{projects.length > 1 ? " l'un de ces projets" : ""}… Toute la conversation serait rangée, pas un seul
        message.
      </p>
      <ul>
        {projects.map((p) => (
          <li key={p.id}>
            <span>
              <strong>{p.label}</strong> <span className="tiny soft">{p.reasons.join(" · ")}</span>
            </span>
            <span className="cluster">
              <button type="button" className="btn small" disabled={busy} onClick={() => void answer(p.id, true)}>
                Associer<span className="sr"> à {p.label}</span>
              </button>
              <button type="button" className="btn small" disabled={busy} onClick={() => void answer(p.id, false)}>
                Ignorer<span className="sr"> {p.label}</span>
              </button>
            </span>
          </li>
        ))}
      </ul>
      <Feedback error={error} />
    </section>
  );
}
