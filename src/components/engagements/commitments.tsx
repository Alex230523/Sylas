"use client";

import Link from "@/components/link";
import { useState } from "react";
import type { Commitment } from "@/domains/engagements/commitments";
import { Dialog } from "../dialog";
import { formatDateTime, formatDay } from "../format";
import { submitHandler } from "../forms";
import { Empty, Tag } from "../hud";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./engagements.module.css";

/** Les promesses (V7 MSG9, étape 12C) : confirmer, corriger, en faire une tâche, marquer accomplie ou ignorer. */
type Project = { id: string; label: string };
const target = (c: Commitment) => (c.id ? { id: c.id } : { source: { ...c.sources[0]!.ref, sentence: c.sources[0]!.sentence } });
const keyOf = (c: Commitment) => c.id ?? `${c.sources[0]!.ref.id}/${c.sources[0]!.sentence}`;

/** La liste reste montée même vide : « Annuler » et les messages d'état survivent au départ de la dernière promesse. */
export function Commitments({ items, projects, empty }: { items: Commitment[]; projects: Project[]; empty?: string }) {
  const { busy, error, notice, run } = useAction();
  const [editing, setEditing] = useState<Commitment | null>(null);
  const [ignored, setIgnored] = useState<string | null>(null);
  const save = (c: Commitment, body: object, said: string) => run(() => api("/api/engagements", { body: { ...target(c), ...body } }), said);
  const ignore = (c: Commitment) =>
    run(async () => {
      const { id } = await api<{ id: string }>("/api/engagements", { body: { ...target(c), status: "ignored" } });
      setIgnored(id);
    });
  const toTask = (c: Commitment) =>
    run(async () => {
      // Demander une tâche confirme la promesse : la tâche porte le texte et l'échéance affichés.
      const id = c.id ?? (await api<{ id: string }>("/api/engagements", { body: { ...target(c), status: "open" } })).id;
      await api("/api/engagements/tache", { body: { id } });
    }, "Tâche créée.");
  return (
    <>
      {items.length === 0 && empty && <Empty>{empty}</Empty>}
      <ul className={styles.list}>
        {items.map((c) => (
          <li key={keyOf(c)} className={styles.item}>
            <h3 className={styles.title}>{c.text}</h3>
            <p className={styles.line}>
              {c.status === "done" ? (
                <Tag kind="status" tone="ok">
                  Tenue
                </Tag>
              ) : c.id ? (
                <Tag kind="status">Suivie</Tag>
              ) : (
                <Tag kind="status" tone="warning">
                  {c.kind === "suggestion" ? "Simple suggestion" : "À valider"}
                </Tag>
              )}
              <span>{c.owner === "moi" ? `à ${c.who}` : `par ${c.who}`}</span>
              {c.dueOn ? <span>pour le {formatDay(c.dueOn)}</span> : c.vague ? <span>« {c.vague} », date à préciser</span> : null}
              {c.contextId && <span className="soft">{projects.find((p) => p.id === c.contextId)?.label}</span>}
            </p>
            <ul className={styles.sources} aria-label="Où c'est dit">
              {c.sources.map((s) => (
                <li key={`${s.ref.id}/${s.sentence}`} className="tiny">
                  <Link href={s.href}>
                    {s.place}, {formatDateTime(s.at)}
                  </Link>
                  {s.excerpt && s.excerpt !== c.text && <span className="soft"> « {s.excerpt} »</span>}
                </li>
              ))}
            </ul>
            {c.proof && (
              <p className={styles.proof}>
                <strong>{c.status === "done" ? "Preuve" : c.proof.sure ? "Preuve possible" : "Peut-être fait, à vérifier"}</strong> :{" "}
                {c.proof.excerpt && `« ${c.proof.excerpt} » `}
                <Link href={c.proof.href}>
                  {c.proof.place}, {formatDateTime(c.proof.at)}
                </Link>
              </p>
            )}
            <div className="cluster">
              {c.status === "done" ? (
                <button type="button" className="btn small" disabled={busy} onClick={() => void save(c, { status: "open" }, "")}>
                  Rouvrir<span className="sr"> : {c.text}</span>
                </button>
              ) : (
                <>
                  {!c.id && (
                    <button
                      type="button"
                      className="btn small primary"
                      disabled={busy}
                      onClick={() => void save(c, { status: "open" }, "Promesse confirmée.")}
                    >
                      Confirmer<span className="sr"> : {c.text}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    className={`btn small${c.id ? " primary" : ""}`}
                    disabled={busy}
                    onClick={() => void save(c, { status: "done", proof: c.proof?.ref ?? null }, "")}
                  >
                    C&apos;est fait<span className="sr"> : {c.text}</span>
                  </button>
                  {c.task ? (
                    <Link className="btn small" href={`/elements/${c.task.id}`}>
                      {c.task.done ? "Tâche terminée" : "Voir la tâche"}
                      <span className="sr"> : {c.task.title}</span>
                    </Link>
                  ) : (
                    <button type="button" className="btn small" disabled={busy} onClick={() => void toTask(c)}>
                      En faire une tâche<span className="sr"> : {c.text}</span>
                    </button>
                  )}
                  <button type="button" className="btn small" disabled={busy} onClick={() => setEditing(c)}>
                    Corriger…<span className="sr"> : {c.text}</span>
                  </button>
                  <button type="button" className="btn small" disabled={busy} onClick={() => void ignore(c)}>
                    Ignorer<span className="sr"> : {c.text}</span>
                  </button>
                </>
              )}
            </div>
          </li>
        ))}
      </ul>
      {ignored && (
        <p role="status" className="tiny cluster">
          <span>Promesse ignorée.</span>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              void run(() => api("/api/engagements/reprendre", { body: { id: ignored } })).then((ok) => ok && setIgnored(null))
            }
          >
            Annuler
          </button>
        </p>
      )}
      {!editing && <Feedback error={error} notice={notice} />}
      {editing && (
        <Dialog open onClose={() => setEditing(null)} title="Corriger la promesse" subtitle={editing.who}>
          <form
            className="stack"
            onSubmit={submitHandler(async (data) => {
              const ok = await save(
                editing,
                {
                  status: "open",
                  text: String(data.get("text") ?? ""),
                  dueOn: String(data.get("dueOn") ?? "") || null,
                  contextId: String(data.get("contextId") ?? "") || null,
                },
                "Promesse enregistrée.",
              );
              if (ok) setEditing(null);
            })}
          >
            <label className="field">
              <span>Ce qui est promis</span>
              <input className="input" name="text" defaultValue={editing.text} maxLength={300} required />
            </label>
            <label className="field">
              <span>Pour le</span>
              <input className="input" type="date" name="dueOn" defaultValue={editing.dueOn ?? ""} />
            </label>
            <label className="field">
              <span>Projet</span>
              <select
                className="select"
                name="contextId"
                defaultValue={projects.some((p) => p.id === editing.contextId) ? editing.contextId! : ""}
              >
                <option value="">Aucun</option>
                {projects.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </label>
            <Feedback error={error} />
            <div className="cluster">
              <button type="submit" className="btn primary" disabled={busy}>
                Enregistrer
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </>
  );
}
