import Link from "@/components/link";
import { Chat } from "@/components/assistant/chat";
import { ProposalCard } from "@/components/assistant/proposal-card";
import { Empty } from "@/components/hud";
import { formatAgo } from "@/components/format";
import { getConversation, listConversations } from "@/domains/assistant/chat";
import { listProposals } from "@/domains/assistant/proposals";
import { getAiSettings } from "@/ai/settings";
import { getCalendarEvent } from "@/domains/calendar/events";
import { meetingPreparationDraft, parseFicheRef } from "@/lib/fiche";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Assistant" };

/**
 * L'assistant SYLAS (ADR 0019) : chat avec Claude Sonnet qui consulte tes
 * données et PROPOSE des actions, à valider ici. Voix du navigateur sur Mac,
 * « Dis Siri, SYLAS » sur iPhone (Réglages › Raccourcis).
 */
export default async function AssistantPage({ searchParams }: { searchParams: Promise<{ c?: string; preparer?: string }> }) {
  await requireOwnerPage();
  const { c, preparer } = await searchParams;
  const pool = getPool();
  // Plan unique 19 : « Préparer avec SYLAS » depuis la fenêtre d'une visio ouvre une conversation neuve, la question prête à relire.
  const prepared = !c ? parseFicheRef(preparer) : null;
  const preparedEvent = prepared?.kind === "evenement" ? await getCalendarEvent(pool, prepared.id) : undefined;
  const draft = preparedEvent ? meetingPreparationDraft(preparedEvent.start, localDate()) : undefined;
  const [conversations, current, pending, settings] = await Promise.all([
    listConversations(pool, 20),
    c ? getConversation(pool, c) : null,
    listProposals(pool, { status: "proposed", limit: 30 }),
    getAiSettings(pool),
  ]);
  const others = pending.filter((p) => p.conversationId !== current?.conversation.id);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Assistant</h1>
          <p className="page-intro">
            SYLAS lit tes tâches, ton agenda, tes mails et tes applications pour répondre. Il ne fait rien seul : il propose, tu valides.
          </p>
        </div>
        <div className="cluster">
          <Link className="btn" href="/assistant">
            Nouvelle conversation
          </Link>
        </div>
      </div>

      {!settings.keySource && (
        <p className="alert" data-tone="warning">
          Pas encore de clé Claude : l&apos;assistant répondra dès qu&apos;elle sera ajoutée dans{" "}
          <Link href="/reglages/ia">Réglages › IA</Link>.
        </p>
      )}

      <div className="g">
        <section className="panel s8" aria-labelledby="conversation-titre">
          <h2 id="conversation-titre" className="lbl">
            <span>{current ? current.conversation.title : "Nouvelle conversation"}</span>
            {current?.conversation.channel === "siri" && <span>Siri</span>}
          </h2>
          <Chat
            key={current?.conversation.id ?? "nouvelle"}
            conversationId={current?.conversation.id ?? null}
            messages={(current?.messages ?? []).map((m) => ({ id: m.id, role: m.role, text: m.text, toolsUsed: m.toolsUsed }))}
            proposals={(current?.proposals ?? []).map((p) => ({
              id: p.id,
              summary: p.summary,
              source: p.source,
              status: p.status,
              error: p.error,
            }))}
            tainted={current?.conversation.tainted ?? false}
            draft={draft}
          />
        </section>

        <div className="s4 stack">
          <section className="panel" aria-labelledby="propositions-titre" id="propositions">
            <h2 id="propositions-titre" className="lbl">
              <span>Propositions à valider</span>
              <span>{others.length}</span>
            </h2>
            {others.length === 0 ? (
              <Empty>Aucune autre proposition en attente.</Empty>
            ) : (
              <div className="stack" style={{ gap: 8 }}>
                {others.map((p) => (
                  <ProposalCard
                    key={p.id}
                    proposal={{ id: p.id, summary: p.summary, source: p.source, status: p.status, error: p.error }}
                  />
                ))}
              </div>
            )}
          </section>
          <section className="panel" aria-labelledby="historique-titre">
            <h2 id="historique-titre" className="lbl">
              <span>Conversations</span>
              <span>{conversations.length}</span>
            </h2>
            {conversations.length === 0 ? (
              <Empty>Aucune conversation pour l&apos;instant.</Empty>
            ) : (
              <ul className="list" style={{ gap: 6 }}>
                {conversations.map((conv) => (
                  <li key={conv.id}>
                    <Link href={`/assistant?c=${conv.id}`} aria-current={conv.id === current?.conversation.id ? "page" : undefined}>
                      {conv.title}
                    </Link>
                    <span className="mono tiny muted">
                      {" "}
                      · {conv.channel === "siri" ? "Siri · " : ""}
                      {formatAgo(conv.updatedAt)}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}
