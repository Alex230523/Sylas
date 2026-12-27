"use client";

import Link from "@/components/link";
import { useState, type ReactNode } from "react";
import { Empty, Tag } from "../hud";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { openComposer } from "./composer/composer-host";
import styles from "./followups.module.css";

/**
 * Les réponses attendues (Communication V7, étape 10A, 12.1) : qui, depuis quand, prochaine relance. Une relance est un
 * brouillon qui s'ouvre dans la fenêtre de rédaction ; une réponse possible vue ailleurs se tranche, jamais seule.
 */
export type PossibleView = {
  followupId: string;
  entryId: string;
  platform: string;
  person: string;
  subject: string;
  at: string;
  atLabel: string;
  excerpt: string;
  words: string[];
  partial: boolean;
  mailHref: string;
  threadHref: string;
};

export type FollowupView = {
  id: string;
  subject: string;
  href: string;
  open: boolean;
  project: { label: string; color: string | null } | null;
  sentLabel: string;
  elapsed: string;
  dueLabel: string | null;
  delayDays: number;
  state: "waiting" | "due" | "ready" | "partial" | "failed" | "closed";
  outcome: string | null;
  remaining: string | null;
  nudges: number;
  recipients: { address: string; name: string; state: "waiting" | "auto" | "failed" | "replied"; at: string | null }[];
  possible: PossibleView | null;
};

const STATE: Record<FollowupView["state"], { label: string; tone?: "ok" | "warning" | "critical" | "info" }> = {
  waiting: { label: "En attente" },
  due: { label: "À relancer", tone: "warning" },
  ready: { label: "Relance prête", tone: "info" },
  partial: { label: "Réponse partielle", tone: "info" },
  failed: { label: "Non remis", tone: "critical" },
  closed: { label: "Clos", tone: "ok" },
};
const PERSON: Record<FollowupView["recipients"][number]["state"], string> = {
  waiting: "pas encore répondu",
  auto: "réponse automatique, toujours attendu",
  failed: "mail non remis",
  replied: "a répondu",
};

function Mark({ state }: { state: string }) {
  return (
    <span className={styles.mark} aria-hidden="true">
      {state === "replied" && (
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round">
          <path d="M4 12l5 5L20 6" />
        </svg>
      )}
    </span>
  );
}

/** « Réponse possible sur WhatsApp » : date, personne, motif, extrait court, et quatre décisions. */
export function PossibleReplyCard({ reply, heading: Heading = "h4" }: { reply: PossibleView; heading?: "h3" | "h4" }) {
  const { busy, error, run } = useAction();
  const [partial, setPartial] = useState(false);
  const decide = (decision: "closed" | "partial" | "unrelated" | "later", remaining?: string) =>
    run(() =>
      api(`/api/mails/suivis/${reply.followupId}/ailleurs`, {
        body: { entryId: reply.entryId, decision, ...(remaining ? { remaining } : {}) },
      }),
    );
  return (
    <section className={styles.possible} aria-label={`Réponse possible sur ${reply.platform} : ${reply.subject}`}>
      <Heading>Réponse possible sur {reply.platform}</Heading>
      <p className={styles.meta}>
        <span>{reply.person}</span>
        <time dateTime={reply.at}>{reply.atLabel}</time>
        <span>
          même fiche, reprend {reply.words.map((w) => `« ${w} »`).join(", ")} de « {reply.subject} »
        </span>
      </p>
      <blockquote>{reply.excerpt}</blockquote>
      {reply.partial && <p className="tiny muted">Extrait seulement : {reply.platform} n&apos;a pas donné le message entier.</p>}
      <p className={styles.links}>
        <Link href={reply.mailHref}>Voir le mail</Link>
        <Link href={reply.threadHref}>Voir la conversation</Link>
      </p>
      {partial ? (
        <form
          onSubmit={submitHandler(async (data) => {
            await decide("partial", String(data.get("remaining") ?? "").trim());
          })}
        >
          <label className="field">
            <span>Ce qui manque encore (facultatif)</span>
            <input className="input" name="remaining" maxLength={500} autoFocus />
          </label>
          <div className={styles.actions}>
            <button type="submit" className="btn primary small" disabled={busy}>
              Garder le suivi ouvert
            </button>
            <button type="button" className="btn small" onClick={() => setPartial(false)}>
              Annuler
            </button>
          </div>
        </form>
      ) : (
        <div className={styles.actions}>
          <button type="button" className="btn primary small" disabled={busy} onClick={() => void decide("closed")}>
            Clôturer la relance
          </button>
          <button type="button" className="btn small" disabled={busy} onClick={() => setPartial(true)}>
            Réponse partielle
          </button>
          <button type="button" className="btn small" disabled={busy} onClick={() => void decide("unrelated")}>
            Sans rapport
          </button>
          <button type="button" className="btn small" disabled={busy} onClick={() => void decide("later")}>
            Plus tard
          </button>
        </div>
      )}
      <Feedback error={error} />
    </section>
  );
}

/** « Préparer la relance » : crée (ou rouvre) le brouillon et l'ouvre dans la fenêtre de rédaction. Rien ne part. */
export function NudgeButton({
  id,
  subject,
  ready,
  primary,
  children,
}: {
  id: string;
  subject: string;
  ready?: boolean;
  primary?: boolean;
  children?: ReactNode;
}) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className={`btn small${primary ? " primary" : ""}`}
        disabled={busy}
        aria-label={`${ready ? "Relire la relance" : "Préparer la relance"} : ${subject}`}
        onClick={() =>
          void run(async () => {
            const { draftId } = await api<{ draftId: string }>(`/api/mails/suivis/${id}/relance`, { body: {} });
            openComposer(draftId);
          })
        }
      >
        {children ?? (ready ? "Relire la relance" : "Préparer la relance")}
      </button>
      <Feedback error={error} />
    </>
  );
}

/** « Suivre la réponse » sur un fil dont le dernier message est d'Alex. */
export function FollowButton({ mailId }: { mailId: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api("/api/mails/suivis", { body: { mailItemId: mailId } }))}
      >
        Suivre la réponse
      </button>
      <Feedback error={error} />
    </>
  );
}

function FollowupItem({ f }: { f: FollowupView }) {
  const { busy, error, run } = useAction();
  const subject = f.subject || "(sans objet)";
  const state = STATE[f.state];
  const save = (body: Record<string, unknown>) => run(() => api(`/api/mails/suivis/${f.id}`, { method: "PATCH", body }));
  return (
    <li className={styles.item} data-open={f.open ? "yes" : "no"}>
      <div className={styles.head}>
        <Link className={styles.title} href={f.href} aria-current={f.open ? "true" : undefined}>
          {subject}
        </Link>
        <Tag kind="status" tone={state.tone}>
          {state.label}
        </Tag>
      </div>
      <ul className={styles.people} aria-label={`Destinataires : ${subject}`}>
        {f.recipients.map((r) => (
          <li key={r.address} className={styles.person} data-state={r.state}>
            <Mark state={r.state} />
            <span className="truncate">{r.name}</span>
            <span className={r.state === "waiting" ? "sr" : undefined}>
              {PERSON[r.state]}
              {r.at ? ` · ${r.at}` : ""}
            </span>
          </li>
        ))}
      </ul>
      <p className={styles.meta}>
        {f.project && (
          <Tag kind="project" color={f.project.color}>
            {f.project.label}
          </Tag>
        )}
        <span>
          Envoyé {f.sentLabel} · {f.elapsed}
        </span>
        {f.dueLabel && <span>Relance {f.dueLabel}</span>}
        {f.nudges > 0 && <span>{f.nudges === 1 ? "relancé une fois" : `relancé ${f.nudges} fois`}</span>}
        {f.outcome && <span>{f.outcome}</span>}
      </p>
      {f.remaining && <p className={styles.missing}>Il manque encore : {f.remaining}</p>}
      {f.possible && <PossibleReplyCard reply={f.possible} heading="h3" />}
      {f.state === "closed" ? (
        <div className={styles.actions}>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            aria-label={`Rouvrir le suivi : ${subject}`}
            onClick={() => void run(() => api(`/api/mails/suivis/${f.id}/rouvrir`, { body: {} }))}
          >
            Rouvrir
          </button>
        </div>
      ) : (
        <>
          <div className={styles.actions}>
            <NudgeButton id={f.id} subject={subject} ready={f.state === "ready"} primary={f.state === "due" || f.state === "ready"} />
            <button
              type="button"
              className="btn small"
              disabled={busy}
              aria-label={`Clore le suivi : ${subject}`}
              onClick={() => void run(() => api(`/api/mails/suivis/${f.id}/clore`, { body: {} }))}
            >
              Clore
            </button>
          </div>
          <details className={styles.settings}>
            <summary>
              Délai et reste à obtenir<span className="sr"> : {subject}</span>
            </summary>
            <form
              onSubmit={submitHandler(async (data) => {
                await save({ days: Number(data.get("days")), remaining: String(data.get("remaining") ?? "").trim() || null });
              })}
            >
              <label className="field">
                <span>Relancer après (jours)</span>
                <input className="input" type="number" name="days" min={1} max={90} required defaultValue={f.delayDays} />
              </label>
              <label className="field">
                <span>Ce qui manque encore</span>
                <input className="input" name="remaining" maxLength={500} defaultValue={f.remaining ?? ""} />
              </label>
              <button type="submit" className="btn small" disabled={busy}>
                Enregistrer
              </button>
            </form>
          </details>
        </>
      )}
      <Feedback error={error} />
    </li>
  );
}

function ProjectDelay({ project, days, fallback }: { project: { id: string; label: string }; days: number | null; fallback: number }) {
  const { busy, error, notice, run } = useAction();
  return (
    <li>
      <form
        onSubmit={submitHandler(async (data) => {
          const value = String(data.get("days") ?? "").trim();
          await run(
            () => api("/api/mails/suivis/delais", { method: "PUT", body: { contextId: project.id, days: value ? Number(value) : null } }),
            "Délai enregistré pour les prochains envois.",
          );
        })}
      >
        <label className="field">
          <span>{project.label} (jours)</span>
          <input
            className="input"
            type="number"
            name="days"
            min={1}
            max={90}
            defaultValue={days ?? ""}
            placeholder={String(fallback)}
            aria-label={`Délai de relance de ${project.label}, en jours`}
          />
        </label>
        <button type="submit" className="btn small" disabled={busy} aria-label={`Enregistrer le délai de ${project.label}`}>
          Enregistrer
        </button>
      </form>
      <Feedback error={error} notice={notice} />
    </li>
  );
}

export function FollowupList({
  open,
  closed,
  projects,
  delays,
  fallback,
}: {
  open: FollowupView[];
  closed: FollowupView[];
  projects: { id: string; label: string }[];
  delays: Record<string, number>;
  fallback: number;
}) {
  return (
    <>
      {open.length === 0 ? (
        <Empty>Tu n&apos;attends aucune réponse. Coche « Suivre la réponse » en envoyant un mail, ou suis un fil déjà envoyé.</Empty>
      ) : (
        <ul className={styles.list} aria-label="Réponses attendues">
          {open.map((f) => (
            <FollowupItem key={f.id} f={f} />
          ))}
        </ul>
      )}
      <div className={styles.foot}>
        {closed.length > 0 && (
          <details className={styles.settings}>
            <summary>Clos ces 30 derniers jours · {closed.length}</summary>
            <ul className={styles.list} aria-label="Suivis clos" style={{ padding: 0 }}>
              {closed.map((f) => (
                <FollowupItem key={f.id} f={f} />
              ))}
            </ul>
          </details>
        )}
        {projects.length > 0 && (
          <details className={styles.settings}>
            <summary>Délai de relance par projet</summary>
            <p className="tiny muted">Vide : {fallback} jours. Un suivi déjà ouvert garde son échéance.</p>
            <ul className={styles.delays}>
              {projects.map((p) => (
                <ProjectDelay key={p.id} project={p} days={delays[p.id] ?? null} fallback={fallback} />
              ))}
            </ul>
          </details>
        )}
      </div>
    </>
  );
}
