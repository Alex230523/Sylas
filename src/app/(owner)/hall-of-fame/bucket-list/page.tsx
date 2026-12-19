import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { BucketForm, BucketLine } from "@/components/memory/hall-forms";
import { localDate } from "@/lib/time";
import { listBucket, listBucketDetails } from "@/domains/halloffame/bucket";
import { BUCKET_STATUS, bucketTags, type BucketDetails } from "@/domains/halloffame/bucket-format";
import { monthLabel } from "@/domains/halloffame/format";
import { getMonthlyIdea } from "@/domains/halloffame/ideas";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { TargetMark } from "@/components/target-mark";

export const metadata = { title: "Bucket list" };

/**
 * Bucket list (lot 6) : la liste « Lore » importée de Notion, et ce qu'Alex
 * y ajoute. Cocher une ligne la date et en fait un trophée ; le 1er du mois,
 * l'une d'elles est proposée comme idée du mois.
 */
export default async function BucketListPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [lines, idea, details] = await Promise.all([listBucket(pool), getMonthlyIdea(pool, today.slice(0, 7)), listBucketDetails(pool)]);
  const open = lines.filter((l) => !l.done);
  const done = lines.filter((l) => l.done);

  return (
    <div className="stack">
      <TargetMark />
      <div>
        <h1 className="page-title">Bucket list</h1>
        <p className="page-intro">Ce que tu veux vivre un jour. Cocher une ligne en fait un trophée.</p>
      </div>
      {idea && (
        <p className="alert">
          Idée de {monthLabel(idea.month)} : <strong>{idea.title}</strong>
          {idea.reason ? ` — ${idea.reason}` : ""}
        </p>
      )}
      <div className="g">
        <Panel id="a-faire" title="À vivre" aside={<b>{open.length}</b>} span={7}>
          <div className="stack">
            <BucketForm />
            {open.length === 0 ? (
              <Empty>Tout est coché, ou la liste est vide : ajoute une envie.</Empty>
            ) : (
              <ul className="list" style={{ gap: 8 }}>
                {open.map((l) => (
                  <li key={l.id} id={`ligne-${l.id}`} className="stack" style={{ gap: 2 }}>
                    <BucketLine id={l.id} title={l.title} done={false} />
                    <DetailsLine details={details.get(l.id)} />
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
        <Panel id="fait" title="Vécu" aside={<b>{done.length}</b>} span={5}>
          {done.length === 0 ? (
            <Empty>Rien de coché pour l&apos;instant.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {done.map((l) => (
                <li key={l.id} id={`ligne-${l.id}`} className="stack" style={{ gap: 2 }}>
                  <BucketLine id={l.id} title={l.title} done />
                  <span className="mono tiny muted">{l.doneOn ? formatDay(l.doneOn) : "coché avant SYLAS"}</span>
                  <DetailsLine details={details.get(l.id)} />
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

/** Ce que la Travel Bucket List de Notion disait de la destination : statut, favori, continent, type, budget, saison, durée. */
function DetailsLine({ details }: { details: BucketDetails | undefined }) {
  if (!details) return null;
  const head = [
    details.status !== "done" ? BUCKET_STATUS[details.status] : "",
    details.favorite ? "★ favori" : "",
    details.booked ? "réservé" : "",
  ];
  const parts = [...head, ...bucketTags(details), details.nights ? `${details.nights} nuits` : "", details.plannedTime ?? ""].filter(
    Boolean,
  );
  return parts.length ? <span className="tiny soft">{parts.join(" · ")}</span> : null;
}
