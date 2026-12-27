import Link from "@/components/link";
import { Empty } from "@/components/hud";
import { formatDayLong } from "@/components/format";
import { listBriefings } from "@/domains/assistant/briefings";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Digest des newsletters" };

/**
 * Digest du vendredi (automatisation « Newsletters en digest ») : les
 * newsletters de la semaine résumées par Claude Haiku. Les newsletters
 * elles-mêmes restent dans la vue « Newsletters » des mails.
 */
export default async function DigestPage() {
  await requireOwnerPage();
  const digests = await listBriefings(getPool(), { kind: "newsletter_digest", limit: 12 });
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Digest des newsletters</h1>
        <p className="page-intro">
          Chaque vendredi à 17 h, les newsletters de la semaine en un seul texte. Horaire et interrupteur :{" "}
          <Link href="/automatisations#digest-newsletters">centre d&apos;automatisations</Link>.
        </p>
      </div>
      {digests.length === 0 ? (
        <section className="panel">
          <Empty>
            Pas encore de digest. Les newsletters de la semaine sont dans <Link href="/mails?vue=newsletters">la vue Newsletters</Link>.
          </Empty>
        </section>
      ) : (
        digests.map((d) => (
          <article key={d.id} className="panel" aria-labelledby={`digest-${d.id}`}>
            <h2 id={`digest-${d.id}`} className="lbl">
              <span>Semaine du {formatDayLong(d.periodStart)}</span>
              <span>{typeof d.facts.newsletters === "number" ? `${d.facts.newsletters} envois` : ""}</span>
            </h2>
            <div className="prose">{d.content}</div>
          </article>
        ))
      )}
    </div>
  );
}
