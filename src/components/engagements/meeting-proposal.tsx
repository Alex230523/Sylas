"use client";

import { useEffect, useState } from "react";
import type { MeetingProposal } from "@/domains/engagements/meetings";
import Link from "../link";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "../messages/inbox.module.css";

/**
 * « SYLAS propose » sous une conversation : un rendez-vous lu dans les messages, ajouté à l'agenda en un clic ou
 * ignoré. Rien ne s'affiche tant qu'il n'y a rien à proposer.
 */
const day = new Intl.DateTimeFormat("fr-BE", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });

export function MeetingProposalBubble({ threadId }: { threadId: string }) {
  const [proposal, setProposal] = useState<MeetingProposal | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    let live = true;
    // Une panne de cette lecture ne gêne pas la conversation : pas de proposition, c'est tout.
    api<{ proposal: MeetingProposal | null }>(`/api/messages/fils/${threadId}/rendez-vous`)
      .then((r) => live && setProposal(r.proposal))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [threadId]);

  if (added)
    return (
      <p className={styles.proposal} role="status">
        Ajouté à l&apos;agenda. <Link href={`/agenda/evenements/${added}`}>Voir l&apos;événement</Link>
      </p>
    );
  if (!proposal) return null;
  const answer = (choice: "add" | "ignore") =>
    run(async () => {
      const result = await api<{ eventId: string | null }>(`/api/messages/fils/${threadId}/rendez-vous`, {
        body: { key: proposal.key, answer: choice },
      });
      setProposal(null);
      if (result.eventId) setAdded(result.eventId);
    });
  return (
    <section className={styles.proposal} aria-label="SYLAS propose">
      <p>
        <strong>SYLAS propose :</strong> « {proposal.title}, {day.format(new Date(`${proposal.date}T12:00:00Z`))} à {proposal.time} » dans
        l&apos;agenda
      </p>
      <span className="cluster">
        <button type="button" className="btn small primary" disabled={busy} onClick={() => void answer("add")}>
          Ajouter
        </button>
        <button type="button" className="btn small" disabled={busy} onClick={() => void answer("ignore")}>
          Ignorer
        </button>
      </span>
      <Feedback error={error} />
    </section>
  );
}
