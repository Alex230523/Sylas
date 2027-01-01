import Link from "@/components/link";
import { formatDateTime } from "@/components/format";
import { Empty, LinkButton } from "@/components/hud";
import { listAudit } from "@/lib/audit/audit";
import { EVENT_LABELS, isEventType } from "@/lib/events/catalog";
import { listEvents } from "@/lib/events/events";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Journaux de SYLAS" };

const PAGE = 50;

/**
 * Journal d'événements (ce qui s'est passé dans SYLAS) et journal d'audit
 * (qui a fait quoi, d'où). Pagination par « avant tel identifiant ».
 * Adresse /reglages/journaux depuis le lot 5 : /journal est le journal
 * personnel (module Journal et habitudes).
 */
export default async function JournalPage({ searchParams }: { searchParams: Promise<{ vue?: string; avant?: string }> }) {
  await requireOwnerPage();
  const { vue, avant } = await searchParams;
  const audit = vue === "audit";
  const before = avant && /^\d+$/.test(avant) ? avant : undefined;
  const pool = getPool();

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Journaux de SYLAS</h1>
        <p className="page-intro">
          Le journal d&apos;événements nourrit les automatisations et les notifications ; le journal d&apos;audit garde la trace de chaque
          connexion et de chaque action sensible. Les deux sont conservés : ce sont la mémoire de SYLAS.
        </p>
      </div>
      <nav className="cluster" aria-label="Choix du journal">
        <Link className={audit ? "btn small" : "btn small primary"} href="/reglages/journaux" aria-current={audit ? undefined : "page"}>
          Événements
        </Link>
        <Link
          className={audit ? "btn small primary" : "btn small"}
          href="/reglages/journaux?vue=audit"
          aria-current={audit ? "page" : undefined}
        >
          Audit
        </Link>
      </nav>
      <section className="panel" aria-label={audit ? "Journal d'audit" : "Journal d'événements"}>
        {audit ? (
          <AuditTable rows={await listAudit(pool, { limit: PAGE, beforeId: before })} />
        ) : (
          <EventsTable rows={await listEvents(pool, { limit: PAGE, beforeId: before })} />
        )}
      </section>
    </div>
  );
}

function EventsTable({ rows }: { rows: Awaited<ReturnType<typeof listEvents>> }) {
  if (!rows.length) return <Empty>Aucun événement.</Empty>;
  return (
    <>
      <div className="table-wrap">
        <table className="table">
          <caption className="sr">Événements, les plus récents d&apos;abord</caption>
          <thead>
            <tr>
              <th scope="col">Quand</th>
              <th scope="col">Événement</th>
              <th scope="col">Par</th>
              <th scope="col">Élément</th>
              <th scope="col">Détail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((e) => (
              <tr key={e.id}>
                <td className="mono tiny">{formatDateTime(e.occurred_at)}</td>
                <td>{isEventType(e.type) ? EVENT_LABELS[e.type] : e.type}</td>
                <td className="mono tiny">{e.actor}</td>
                <td>{e.item_id ? <Link href={`/elements/${e.item_id}`}>{e.item_title ?? "Élément"}</Link> : "—"}</td>
                <td className="mono tiny muted">{summarize(e.payload)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === PAGE && (
        <LinkButton href={`/reglages/journaux?avant=${rows.at(-1)!.id}`} icon="next">
          Plus ancien
        </LinkButton>
      )}
    </>
  );
}

function AuditTable({ rows }: { rows: Awaited<ReturnType<typeof listAudit>> }) {
  if (!rows.length) return <Empty>Aucune entrée d&apos;audit.</Empty>;
  return (
    <>
      <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Journal d'audit, les plus récents d'abord">
        <table className="table">
          <caption className="sr">Journal d&apos;audit, les plus récents d&apos;abord</caption>
          <thead>
            <tr>
              <th scope="col">Quand</th>
              <th scope="col">Action</th>
              <th scope="col">Par</th>
              <th scope="col">Cible</th>
              <th scope="col">Adresse</th>
              <th scope="col">Détail</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((a) => (
              <tr key={a.id}>
                <td className="mono tiny">{formatDateTime(a.at)}</td>
                <td className="mono tiny">{a.action}</td>
                <td className="mono tiny">{a.actor}</td>
                <td className="mono tiny">{a.target ? a.target.slice(0, 12) : "—"}</td>
                <td className="mono tiny">{a.ip_address ?? "—"}</td>
                <td className="mono tiny muted">{summarize(a.details)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === PAGE && (
        <LinkButton href={`/reglages/journaux?vue=audit&avant=${rows.at(-1)!.id}`} icon="next">
          Plus ancien
        </LinkButton>
      )}
    </>
  );
}

/** Résumé court d'une charge utile JSON (au plus 120 caractères). */
function summarize(payload: Record<string, unknown>): string {
  const text = Object.entries(payload)
    .map(([k, v]) => `${k}: ${typeof v === "object" ? JSON.stringify(v) : String(v)}`)
    .join(" · ");
  return text.length > 120 ? `${text.slice(0, 117)}…` : text || "—";
}
