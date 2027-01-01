import Link from "@/components/link";
import { formatDateTime } from "@/components/format";
import { Empty, Panel, LinkButton } from "@/components/hud";
import styles from "@/components/messages/media.module.css";
import { RemoveSaved } from "@/components/messages/saved-remove";
import { listSaved, SAVED_LIMIT } from "@/domains/messages/saved";
import { isModuleEnabled } from "@/lib/modules/settings";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Messages enregistrés" };

/** Messages enregistrés (Communication V7, MSG5, étape 15A) : les bulles gardées de toutes les plateformes, dans SYLAS seulement. */
export default async function SavedMessagesPage({ searchParams }: { searchParams: Promise<{ q?: string; plateforme?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const params = await searchParams;
  const q = typeof params.q === "string" ? params.q.slice(0, 100) : "";
  const platform = typeof params.plateforme === "string" ? params.plateforme : "";
  const on = await isModuleEnabled(pool, "messages");
  const saved = on ? await listSaved(pool, getKeyring(), { q, platform: platform || undefined }) : null;
  return (
    <div className="stack">
      <div>
        <LinkButton href="/messages" icon="back">
          Messages
        </LinkButton>
        <h1 className="page-title">Messages enregistrés</h1>
        <p className="page-intro">Les messages que tu gardes sous la main, toutes plateformes confondues. Rien ne change à la source.</p>
      </div>
      {!saved ? (
        <Empty>Le module Messages est coupé.</Empty>
      ) : saved.total === 0 ? (
        <Empty>Aucun message enregistré. Dans une conversation, ouvre « ⋯ » à côté d&apos;un message, puis « Enregistrer ».</Empty>
      ) : (
        <Panel id="enregistres" title="Enregistrés" aside={saved.messages.length}>
          <form className="cluster" role="search" aria-label="Filtrer les messages enregistrés" action="/messages/enregistres">
            <label className="field">
              <span>Chercher</span>
              <input className="input" type="search" name="q" defaultValue={q} placeholder="Personne, groupe ou texte" maxLength={100} />
            </label>
            <label className="field">
              <span>Plateforme</span>
              <select className="select" name="plateforme" defaultValue={platform}>
                <option value="">Toutes</option>
                {saved.platforms.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
            </label>
            <button type="submit" className="btn">
              Filtrer
            </button>
            {(q || platform) && (
              <Link className="btn" href="/messages/enregistres">
                Tout afficher
              </Link>
            )}
          </form>
          {saved.messages.length === 0 && <p className="empty">Aucun message enregistré ne correspond.</p>}
          <ul className={styles.rows}>
            {saved.messages.map((m) => {
              const who = m.outgoing ? "Vous" : (m.author ?? m.title);
              return (
                <li key={m.entryId} className={styles.item}>
                  <p className={m.state === "ok" ? styles.excerpt : "muted"}>
                    {m.state === "deleted"
                      ? "Message supprimé à la source : son texte n'existe plus."
                      : m.state === "private"
                        ? "Conversation privée : ouvre-la pour lire ce message."
                        : m.text || "Pièce jointe"}
                  </p>
                  <p className="tiny soft">
                    {m.state === "ok" && who !== m.title ? `${who} · ` : ""}
                    {m.title} · {m.platform} · {formatDateTime(m.sentAt)}
                  </p>
                  <div className="cluster">
                    {m.state !== "deleted" && (
                      <Link className="btn small" href={`/messages?fil=${m.threadId}#bulle-${m.entryId}`}>
                        Voir dans la conversation<span className="sr"> avec {m.title}</span>
                      </Link>
                    )}
                    <RemoveSaved entryId={m.entryId} about={`le message de ${m.title}`} />
                  </div>
                </li>
              );
            })}
          </ul>
          {saved.partial && <p className="tiny muted">Seuls les {SAVED_LIMIT} derniers messages enregistrés sont montrés.</p>}
        </Panel>
      )}
    </div>
  );
}
