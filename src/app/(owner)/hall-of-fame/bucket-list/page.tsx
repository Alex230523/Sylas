import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { BucketForm, BucketLine } from "@/components/memory/hall-forms";
import { HallTabs } from "@/components/memory/tabs";
import { localDate } from "@/lib/time";
import { listBucket } from "@/domains/halloffame/bucket";
import { monthLabel } from "@/domains/halloffame/format";
import { getMonthlyIdea } from "@/domains/halloffame/ideas";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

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
  const [lines, idea] = await Promise.all([listBucket(pool), getMonthlyIdea(pool, today.slice(0, 7))]);
  const open = lines.filter((l) => !l.done);
  const done = lines.filter((l) => l.done);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Bucket list</h1>
        <p className="page-intro">Ce que tu veux vivre un jour. Cocher une ligne en fait un trophée.</p>
      </div>
      <HallTabs current="/hall-of-fame/bucket-list" />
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
                  <li key={l.id}>
                    <BucketLine id={l.id} title={l.title} done={false} />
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
                <li key={l.id} className="stack" style={{ gap: 2 }}>
                  <BucketLine id={l.id} title={l.title} done />
                  <span className="mono tiny muted">{l.doneOn ? formatDay(l.doneOn) : "coché avant SYLAS"}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
