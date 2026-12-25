"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import type { NetworkView } from "@/domains/crm/network";
import { LEVEL_LABEL, type Level } from "@/domains/crm/network-proximity";
import { api } from "../use-api";

type Point = { x: number; y: number };

/**
 * Communication V7, étape 16C (C10) : quelques questions concrètes sur une place. Un « oui » fixe la couronne annoncée, un
 * « non » ne change rien ; dans les deux cas, la question ne revient pas.
 */
export function NetworkQuestions({ questions }: { questions: NetworkView["questions"] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ text: string; undo?: () => Promise<unknown> } | null>(null);
  const run = async (work: () => Promise<{ text: string; undo?: () => Promise<unknown> }>) => {
    setBusy(true);
    try {
      setNotice(await work());
      router.refresh();
    } catch (error) {
      setNotice({ text: (error as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const answer = (q: NetworkView["questions"][number], yes: boolean) =>
    run(async () => {
      const { previous, previousPosition } = await api<{ previous: Level | null; previousPosition: Point | null }>(
        "/api/contacts/reseau/question",
        { body: { personId: q.personId, question: q.question, level: yes ? q.level : null } },
      );
      return yes
        ? {
            text: `C'est noté : « ${LEVEL_LABEL[q.level]} ».`,
            undo: () =>
              api("/api/contacts/reseau/proximite", { body: { personId: q.personId, level: previous, position: previousPosition } }),
          }
        : { text: "C'est noté, rien ne change." };
    });
  if (!questions.length && !notice) return null;
  return (
    <section className="panel" aria-labelledby="questions-reseau">
      <h2 id="questions-reseau" className="lbl">
        Une question sur ton réseau
      </h2>
      {questions.length > 0 && (
        <ul className="list">
          {questions.map((q) => (
            <li key={`${q.personId}/${q.question}`} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
              <span className="grow">{q.text}</span>
              <span className="cluster" role="group" aria-label={q.text}>
                <button type="button" className="btn" disabled={busy} onClick={() => void answer(q, true)}>
                  Oui, dans « {LEVEL_LABEL[q.level]} »
                </button>
                <button type="button" className="btn" disabled={busy} onClick={() => void answer(q, false)}>
                  Non
                </button>
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="tiny muted">Ta réponse ne change que sa place dans cette carte, jamais un lien ni une étiquette.</p>
      <p role="status" className="tiny">
        {notice?.text}{" "}
        {notice?.undo && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(async () => (await notice.undo!(), { text: "Place précédente rétablie." }))}
          >
            Annuler
          </button>
        )}
      </p>
    </section>
  );
}
