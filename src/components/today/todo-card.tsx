import { LinkButton } from "@/components/hud";
import Link from "@/components/link";
import type { ReactNode } from "react";
import type { MailAttention } from "@/domains/mail/attention";
import type { Followup } from "@/domains/mail/followups";
import type { PossibleReply } from "@/domains/mail/followup-elsewhere";
import type { SlackWaiting } from "@/domains/mail/slack";
import type { ThreadAttention } from "@/domains/messages/attention";
import type { Touch } from "@/domains/crm/touch-rules";
import type { Task } from "@/domains/tasks/tasks";
import { daysBetween, localDate } from "@/lib/time";
import { ageLabel, ageTone, followUpText } from "@/lib/today-panels";
import { formatDay } from "../format";
import { Empty, Panel } from "../hud";
import { NudgeButton, PossibleReplyCard } from "../mail/followups";
import { toPossibleView } from "../mail/followup-view";
import { FicheButton } from "./fiche-dialog";
import { PrepareMessage } from "./prepare-message";
import { SlackWaitingActions } from "./slack-waiting";
import { HandledButton, ThreadHandledButton, TodoFilter, type TodoGroup } from "./todo-filter";
import styles from "./todo.module.css";

/**
 * « À traiter » (Communication V7, étape 10B, 12.4 ; maquette Givre d'Aujourd'hui) : mails, messages et relances au
 * même endroit. Chaque ligne n'apparaît qu'une fois, avec tous ses motifs ; les nombres sont ceux des lignes, toutes
 * consultables ici. Regarder cette carte ne marque rien lu.
 */
const FIRST = 4;
const ICON: Record<TodoGroup, string> = {
  mails: "M3 6h18v12H3zM3 7l9 6 9-6",
  messages: "M4 5h16v11H9l-5 4z",
  relances: "M12 7v5l3 2M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18z",
  relations: "M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z",
};
const KIND: Record<TodoGroup, string> = { mails: "Mail", messages: "Message", relances: "Relance", relations: "Relation" };

function reasonLabel(m: MailAttention, today: string): string[] {
  const reasons = m.reasons.map((r) => {
    switch (r) {
      case "reply":
        return "attend ta réponse";
      case "due":
        return m.dueOn! < today
          ? `échéance dépassée (${formatDay(m.dueOn!)})`
          : m.dueOn === today
            ? "échéance aujourd'hui"
            : `échéance ${formatDay(m.dueOn!)}`;
      case "bill":
        return "facture reçue";
      case "meeting":
        return "rendez-vous à confirmer";
      case "action":
        return "demande une action";
      case "important":
        return "important, non lu";
      case "document":
        return "document à consulter";
    }
  });
  return m.relation ? [...reasons, m.relation] : reasons;
}

function Row({
  group,
  kind,
  hat,
  title,
  meta,
  age,
  tone,
  children,
}: {
  group: TodoGroup;
  kind?: string;
  hat?: string | null;
  title: ReactNode;
  meta: string;
  age: number | null;
  tone?: "critical" | "warning";
  children: ReactNode;
}) {
  return (
    <li data-hat={hat ?? ""}>
      <span className={styles.icon} data-group={group}>
        <svg
          aria-hidden="true"
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d={ICON[group]} />
        </svg>
        <span className="sr">{kind ?? KIND[group]}</span>
      </span>
      <span className={styles.text}>
        {title}
        <span className={styles.meta}>{meta}</span>
      </span>
      <span className="fact-age" data-tone={tone}>
        {age === null ? "" : ageLabel(age)}
      </span>
      <span className={styles.actions}>{children}</span>
    </li>
  );
}

/** Les premières lignes, puis toutes les autres repliées : le nombre affiché se vérifie sur place. */
function Rows({ label, rows, more }: { label: string; rows: ReactNode[]; more: (n: number) => string }) {
  if (!rows.length) return null;
  return (
    <>
      <ul className={styles.rows} aria-label={label}>
        {rows.slice(0, FIRST)}
      </ul>
      {rows.length > FIRST && (
        <details className={styles.more}>
          <summary>{more(rows.length - FIRST)}</summary>
          <ul className={styles.rows} aria-label={`${label}, suite`}>
            {rows.slice(FIRST)}
          </ul>
        </details>
      )}
    </>
  );
}

export function TodoCard({
  today,
  mails,
  olderMails,
  threads,
  slack,
  followups,
  possible,
  waiting,
  touches,
}: {
  today: string;
  mails: MailAttention[];
  /** Les mails qui auraient un motif mais dépassent la limite d'âge (Réglages › Mails) : on en dit le nombre. */
  olderMails?: { count: number; capped: boolean; days: number } | null;
  threads: ThreadAttention[];
  slack: SlackWaiting[];
  followups: Followup[];
  possible: PossibleReply[];
  waiting: Task[];
  /** Relations à entretenir échues (V7, 10C), sans celles dont un mail suivi attend déjà la réponse. */
  touches: Touch[];
}) {
  const days = (at: Date) => daysBetween(localDate(at), today);
  const byTask = new Map(followups.map((f) => [f.taskId, f]));
  const followedTasks = new Set(waiting.map((t) => t.id));

  const mailRows = mails.map((m) => {
    const reply = m.reasons.includes("reply");
    return (
      <Row
        key={m.id}
        group="mails"
        hat={m.contextId}
        title={
          <FicheButton fiche={`mail:${m.id}`} className="fact-title-open">
            {m.title}
          </FicheButton>
        }
        meta={[m.from, ...reasonLabel(m, today)].join(" · ")}
        age={days(m.receivedAt)}
        tone={m.dueOn && m.dueOn <= today ? "critical" : reply ? ageTone(days(m.receivedAt), 2, 3) : undefined}
      >
        {/* La réponse se prépare dans le mail (brouillon), elle ne part jamais d'ici. */}
        <Link
          className={`btn small${reply ? " primary" : ""}`}
          href={reply ? `/mails/${m.id}#reponse` : `/mails/${m.id}`}
          aria-label={`${reply ? "Répondre" : "Ouvrir"} : ${m.title}`}
        >
          {reply ? "Répondre" : "Ouvrir"}
        </Link>
        <HandledButton id={m.id} subject={m.title} />
      </Row>
    );
  });

  const messageRows = [
    ...threads.map((t) => (
      <Row
        key={t.id}
        group="messages"
        hat={t.contextId}
        title={
          <Link href={`/messages?fil=${t.id}`} className="fact-title-open">
            {t.title}
          </Link>
        }
        meta={[
          t.platform,
          t.excerpt ? `« ${t.excerpt} »` : "",
          t.due ? `réponse attendue le ${formatDay(t.due)}` : "",
          t.unread > 0 ? `${t.unread} non lu${t.unread > 1 ? "s" : ""}` : "",
          t.reasons.includes("question") ? "pose une question" : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        age={days(t.at)}
        tone={t.due && t.due <= today ? "critical" : ageTone(days(t.at), 2, 3)}
      >
        <Link className="btn small" href={`/messages?fil=${t.id}`} aria-label={`Répondre : ${t.title} sur ${t.platform}`}>
          Répondre
        </Link>
        <ThreadHandledButton id={t.id} subject={t.title} />
      </Row>
    )),
    ...slack.map((w) => {
      const label = w.kind === "dm" ? `${w.author} sur Slack` : `${w.author} dans ${w.place}`;
      return (
        <Row
          key={w.id}
          group="messages"
          kind="Slack"
          hat={w.contextId}
          title={
            w.threadId ? (
              <Link href={`/messages?fil=${w.threadId}`}>{w.excerpt || "(message sans texte)"}</Link>
            ) : (
              w.excerpt || "(message sans texte)"
            )
          }
          meta={`${label}${w.messages > 1 ? ` · ${w.messages} messages` : ""}`}
          age={days(w.receivedAt)}
          tone={ageTone(days(w.receivedAt), 2, 3)}
        >
          <SlackWaitingActions id={w.id} label={label} permalink={w.permalink} taskId={w.taskId} />
        </Row>
      );
    }),
  ];

  const followupRow = (f: Followup, hat: string | null) => {
    const who = f.recipients
      .filter((r) => r.state !== "replied")
      .map((r) => r.name || r.address)
      .join(", ");
    const due = f.dueOn && f.dueOn <= today;
    return (
      <Row
        key={f.id}
        group="relances"
        kind="Mail"
        hat={hat}
        title={
          <FicheButton fiche={`tache:${f.taskId}`} className="fact-title-open">
            {f.subject || "(sans objet)"}
          </FicheButton>
        }
        meta={[
          who || "une réponse",
          f.state === "failed"
            ? "mail non remis"
            : f.state === "ready"
              ? "relance prête"
              : due
                ? "à relancer"
                : f.dueOn
                  ? `relance ${formatDay(f.dueOn)}`
                  : "",
        ]
          .filter(Boolean)
          .join(" · ")}
        age={days(f.sentAt)}
        tone={f.state === "failed" ? "critical" : ageTone(days(f.sentAt), 7, 14)}
      >
        <NudgeButton id={f.id} subject={f.subject || "(sans objet)"} ready={f.state === "ready"}>
          {f.state === "ready" ? "Relire" : "Relancer"}
        </NudgeButton>
      </Row>
    );
  };
  const waitingRows = [
    ...followups.filter((f) => !followedTasks.has(f.taskId)).map((f) => followupRow(f, f.project?.id ?? null)),
    ...waiting.map((t) => {
      const followup = byTask.get(t.id);
      if (followup) return followupRow(followup, t.contextId);
      const age = days(t.updatedAt);
      return (
        <Row
          key={t.id}
          group="relances"
          kind="Tâche"
          hat={t.contextId}
          title={
            <FicheButton fiche={`tache:${t.id}`} className="fact-title-open">
              {t.title}
            </FicheButton>
          }
          meta={t.waitingFor ?? "une réponse"}
          age={age}
          tone={ageTone(age, 7, 14)}
        >
          <PrepareMessage
            action="Relancer"
            label={t.title}
            title={`Relancer${t.waitingFor ? ` ${t.waitingFor}` : ""}`}
            text={followUpText({ what: t.title, days: age })}
            sourceHref={`/taches/${t.id}`}
            sourceLabel="Ouvrir la tâche"
          />
        </Row>
      );
    }),
  ];

  const touchRows = touches.map((t) => {
    const last = [t.lastExchange, t.lastEncounter].filter((d): d is Date => d !== null).sort((a, b) => b.getTime() - a.getTime())[0];
    return (
      <Row
        key={t.personId}
        group="relations"
        hat={t.contextId}
        title={
          <Link href={`/contacts/${t.personId}?onglet=relation`} className="fact-title-open">
            {t.name}
          </Link>
        }
        meta={`prendre des nouvelles · tu voulais tous les ${t.days} jours`}
        age={last ? days(last) : null}
      >
        <Link
          className="btn small"
          href={`/contacts/${t.personId}?onglet=relation#message`}
          aria-label={`Préparer un message pour ${t.name}`}
        >
          Préparer
        </Link>
      </Row>
    );
  });

  const total = mailRows.length + messageRows.length + waitingRows.length + touchRows.length;
  const older = olderMails?.count ? (
    <p className="tiny muted" style={{ margin: 0 }} data-older-mails={olderMails.count}>
      {olderMails.capped ? "Plus de 300 mails" : olderMails.count > 1 ? `${olderMails.count} mails` : "1 mail"} de plus de {olderMails.days}{" "}
      jours {olderMails.count > 1 ? "ne sont pas montrés" : "n'est pas montré"}.{" "}
      <Link href="/reglages/mails#anciens">Régler ou faire le ménage</Link>
    </p>
  ) : null;
  return (
    <Panel id="attente" title="À traiter" span={12} aside={total ? <b>{total}</b> : undefined}>
      {total === 0 ? (
        <>
          <Empty>Personne n&apos;attend rien de toi, et tu n&apos;attends personne. Une tâche mise « en attente de … » se suit ici.</Empty>
          {older}
        </>
      ) : (
        <div className="stack" style={{ gap: 12 }}>
          <TodoFilter
            groups={[
              {
                id: "mails" as const,
                label: "Mails",
                count: mailRows.length,
                content: <Rows label="Mails" rows={mailRows} more={(n) => `${n} autre${n > 1 ? "s" : ""} mail${n > 1 ? "s" : ""}`} />,
              },
              {
                id: "messages" as const,
                label: "Messages",
                count: messageRows.length,
                content: (
                  <Rows label="Messages" rows={messageRows} more={(n) => `${n} autre${n > 1 ? "s" : ""} message${n > 1 ? "s" : ""}`} />
                ),
              },
              {
                id: "relances" as const,
                label: "Relances",
                count: waitingRows.length,
                content: (
                  <div className="stack" style={{ gap: 8 }}>
                    {possible.slice(0, 2).map((p) => (
                      <PossibleReplyCard key={p.followupId} reply={toPossibleView(p)} heading="h3" />
                    ))}
                    <Rows label="Relances" rows={waitingRows} more={(n) => `${n} autre${n > 1 ? "s" : ""} relance${n > 1 ? "s" : ""}`} />
                  </div>
                ),
              },
              {
                id: "relations" as const,
                label: "Relations",
                count: touchRows.length,
                content: (
                  <Rows label="Relations" rows={touchRows} more={(n) => `${n} autre${n > 1 ? "s" : ""} relation${n > 1 ? "s" : ""}`} />
                ),
              },
            ].filter((g) => g.count > 0)}
          />
          {mailRows.length > 1 && (
            <details className="tiny muted">
              <summary>Pourquoi cet ordre ?</summary>
              Les échéances d&apos;aujourd&apos;hui ou dépassées depuis moins d&apos;un mois d&apos;abord, puis l&apos;urgence relevée au
              tri et le nombre de motifs. Un mail qui traîne plus de deux semaines descend peu à peu ; à égalité, le plus récent passe
              devant. Regarder cette liste ne marque rien lu.
            </details>
          )}
          {older}
          <p className={styles.foot}>
            <LinkButton href="/mails">Mails</LinkButton>
            {messageRows.length > 0 && <LinkButton href="/messages">Messages</LinkButton>}
            {touchRows.length > 0 && <LinkButton href="/contacts/relations">Relations</LinkButton>}
            {followups.length > 0 && <LinkButton href="/mails?vue=suivis">Réponses attendues</LinkButton>}
          </p>
        </div>
      )}
    </Panel>
  );
}
