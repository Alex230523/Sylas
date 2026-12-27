"use client";

import Link from "@/components/link";
import { useEffect, useState } from "react";
import type { Operation, PersonOperations as Content, SuggestedOperation } from "@/domains/crm/person-operations";
import { formatSignedCents } from "@/domains/finances/format";
import { formatDayYear } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./person-details.module.css";

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const sure = (o: SuggestedOperation) => o.reason === "iban" && o.others.length === 0;

function Line({ operation, children, hint }: { operation: Operation; hint?: string; children: React.ReactNode }) {
  return (
    <li className={styles.row}>
      <span className={styles.text}>
        <span className={styles.label}>
          {formatDayYear(operation.bookedOn)}
          {hint && ` · ${hint}`}
        </span>
        <Link href={`/finances/transactions/${operation.id}`}>{operation.title}</Link>{" "}
        <span className="mono">{formatSignedCents(operation.amountCents)}</span>
      </span>
      <span className="cluster">{children}</span>
    </li>
  );
}

/** Opérations de Finances d'une personne : proposées avec leur raison, reliées ou dissociées à la main. Finances ne change pas. */
export function PersonOperations({ personId }: { personId: string }) {
  const [content, setContent] = useState<Content | null>(null);
  const { busy, error, errorCode, notice, run, setNotice } = useAction();
  const quiet = { refresh: false } as const;
  const read = async () => setContent(await api<Content>(`/api/people/${personId}/operations`));
  const load = () => run(read, "", quiet);
  useEffect(() => {
    let current = true;
    api<Content>(`/api/people/${personId}/operations`)
      .then((data) => current && setContent(data))
      // Le bouton « Chercher » reste : il redemande, et montre alors l'erreur.
      .catch(() => {});
    return () => {
      current = false;
    };
  }, [personId]);
  const decide = async (operations: Operation[], decision: "link" | "refuse" | "unlink", done: string) => {
    const ok = await run(
      async () => {
        await api("/api/contacts/prive/operations", { body: { personId, transactionIds: operations.map((o) => o.id), decision } });
        await read();
      },
      "",
      quiet,
    );
    if (ok) setNotice(done);
  };
  const ready = content?.suggested.filter(sure) ?? [];
  return (
    <section aria-labelledby="prive-operations" aria-busy={busy}>
      <h3 id="prive-operations" className="lbl tiny">
        Opérations de Finances
      </h3>
      <Feedback error={error} code={errorCode} notice={notice} />
      {!content ? (
        <button type="button" className="btn small" disabled={busy} onClick={() => void load()}>
          Chercher les opérations
        </button>
      ) : (
        <>
          {content.linkedTotal > 0 && (
            <>
              <p className="tiny muted">
                {plural(content.linkedTotal, "opération reliée", "opérations reliées")} : reçu {formatSignedCents(content.receivedCents)},
                payé {formatSignedCents(content.paidCents)}.
              </p>
              <ul className={styles.rows} aria-label="Opérations reliées">
                {content.linked.map((o) => (
                  <Line key={o.id} operation={o}>
                    <button
                      type="button"
                      className="btn small"
                      disabled={busy}
                      onClick={() => void decide([o], "unlink", "Dissociée. L'opération reste dans Finances.")}
                    >
                      Dissocier<span className="sr"> {o.title}</span>
                    </button>
                  </Line>
                ))}
              </ul>
            </>
          )}
          {content.suggestedTotal > 0 ? (
            <>
              <p className="tiny muted">{plural(content.suggestedTotal, "opération proposée", "opérations proposées")}, à vérifier.</p>
              <ul className={styles.rows} aria-label="Opérations proposées">
                {content.suggested.map((o) => (
                  <Line
                    key={o.id}
                    operation={o}
                    hint={`${o.reason === "iban" ? "compte reconnu" : "nom seulement"}${o.others.length ? ` · peut aussi concerner ${o.others.join(", ")}` : ""}`}
                  >
                    <button type="button" className="btn small" disabled={busy} onClick={() => void decide([o], "link", "Reliée.")}>
                      Relier<span className="sr"> {o.title}</span>
                    </button>
                    <button
                      type="button"
                      className="btn small"
                      disabled={busy}
                      onClick={() => void decide([o], "refuse", "Écartée : elle ne sera plus proposée.")}
                    >
                      Écarter<span className="sr"> {o.title}</span>
                    </button>
                  </Line>
                ))}
              </ul>
              {ready.length > 1 && (
                <button type="button" className="btn small" disabled={busy} onClick={() => void decide(ready, "link", "Reliées.")}>
                  Relier les {ready.length} au compte reconnu
                </button>
              )}
            </>
          ) : (
            content.linkedTotal === 0 && <p className="empty">Aucune opération des trois dernières années ne correspond.</p>
          )}
        </>
      )}
    </section>
  );
}
