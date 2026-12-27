import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { Empty } from "@/components/hud";
import { listSharedBucket } from "@/domains/halloffame/shared-bucket";
import { withMemberScope } from "@/lib/db/member-scope";
import { getPool } from "@/server/runtime";
import { requireMemberSpace } from "@/server/session";

export const metadata = { title: "Bucket list" };

/**
 * Espace « Bucket list » d'un proche : ce qu'Alex rêve de vivre (dont ses
 * destinations de voyage, avec continent, type, budget et saison), en
 * lecture seule. Une idée pour un week-end ensemble, ou pour un cadeau.
 */
export default async function SharedBucketPage() {
  const { session } = await requireMemberSpace("bucket-list");
  const lines = await withMemberScope(getPool(), session.userId, (db) => listSharedBucket(db));
  const open = lines.filter((l) => !l.done);
  const done = lines.filter((l) => l.done);

  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link href="/proches">← Mes espaces</Link>
        </p>
        <h1 className="page-title">Bucket list d&apos;Alex</h1>
        <p className="page-intro">Ce qu&apos;Alex rêve de vivre. Une idée de week-end ou de cadeau ? Parles-en avec lui.</p>
      </div>
      <section className="panel" aria-labelledby="a-vivre">
        <h2 id="a-vivre" className="lbl">
          <span>À vivre</span>
          <b>{open.length}</b>
        </h2>
        {open.length === 0 ? (
          <Empty>Rien pour l&apos;instant.</Empty>
        ) : (
          <ul className="list">
            {open.map((l) => (
              <li key={l.id} className="stack" style={{ gap: 2 }}>
                <span>
                  {l.favorite && <span aria-label="Favori">★ </span>}
                  <strong>{l.title}</strong>
                  {l.status && <span className="tiny soft"> · {l.status}</span>}
                </span>
                {l.tags.length > 0 && <span className="tiny soft">{l.tags.join(" · ")}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
      {done.length > 0 && (
        <section className="panel" aria-labelledby="vecu">
          <h2 id="vecu" className="lbl">
            <span>Déjà vécu</span>
            <b>{done.length}</b>
          </h2>
          <ul className="list">
            {done.map((l) => (
              <li key={l.id} className="row">
                <span>{l.title}</span>
                <span className="mono tiny muted">{l.doneOn ? formatDay(l.doneOn) : ""}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
