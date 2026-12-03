import Link from "next/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { HallTabs } from "@/components/memory/tabs";
import { localDate } from "@/lib/time";
import { lifeTimeline, TIMELINE_KIND_LABELS } from "@/domains/halloffame/timeline";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Frise de vie" };

/** Frise de vie (lot 6) : voyages, billets, trophées et rêves cochés, année par année. */
export default async function TimelinePage() {
  await requireOwnerPage();
  const years = await lifeTimeline(getPool(), {}, localDate());

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Frise de vie</h1>
        <p className="page-intro">Tout ce qui a compté, du plus récent au plus ancien.</p>
      </div>
      <HallTabs current="/hall-of-fame/frise" />
      {years.length === 0 && (
        <Panel id="vide" title="Frise" span={12}>
          <Empty>La frise se remplit avec tes voyages, tes billets, tes trophées et ta bucket list.</Empty>
        </Panel>
      )}
      <div className="g">
        {years.map(({ year, entries }) => (
          <Panel key={year} id={`annee-${year}`} title={String(year)} aside={<b>{entries.length}</b>} span={12}>
            <ol className="timeline">
              {entries.map((e, i) => (
                <li key={`${e.kind}-${e.href}-${i}`} data-kind={e.kind}>
                  <span className="mono tiny muted">
                    {formatDay(e.day).toUpperCase()} · {TIMELINE_KIND_LABELS[e.kind].toUpperCase()}
                  </span>
                  <div>
                    <Link href={e.href}>{e.title}</Link>
                  </div>
                  {e.detail && (
                    <p className="tiny soft" style={{ margin: 0 }}>
                      {e.detail}
                    </p>
                  )}
                </li>
              ))}
            </ol>
          </Panel>
        ))}
      </div>
    </div>
  );
}
