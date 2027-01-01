import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { QuoteForm, QuoteRemove } from "@/components/notes/note-forms";
import { localDate } from "@/lib/time";
import { listQuotes, quoteOfDay } from "@/domains/notes/quotes";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Citations" };

/** Citations (lot 7) : la base « Citations » de Notion ; une par jour sur le cockpit. */
export default async function QuotesPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [quotes, today] = await Promise.all([listQuotes(pool), quoteOfDay(pool, localDate())]);
  const themes = [...new Set(quotes.map((q) => q.theme ?? "Sans thème"))];
  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Citations</h1>
          <p className="page-intro">Une citation par jour sur le cockpit, choisie dans cette liste.</p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ajouter une citation",
              title: "Ajouter une citation",

              content: <QuoteForm />,
            },
          ]}
        />
      </div>
      <div className="g">
        <Panel id="du-jour" title="Citation du jour" span={12}>
          {today ? (
            <blockquote className="quote">
              <p>« {today.text} »</p>
              {today.author && <footer className="tiny muted">— {today.author}</footer>}
            </blockquote>
          ) : (
            <Empty>Aucune citation : ajoute la première, ou importe la base de Notion.</Empty>
          )}
        </Panel>
        <Panel id="toutes" title="Toutes les citations" aside={<b>{quotes.length}</b>} span={12}>
          {quotes.length === 0 ? (
            <Empty>La liste est vide.</Empty>
          ) : (
            <div className="stack">
              {themes.map((theme) => (
                <section key={theme} className="stack" style={{ gap: 6 }} aria-label={theme}>
                  <h2 className="mono tiny muted">{theme}</h2>
                  <ul className="list" style={{ gap: 8 }}>
                    {quotes
                      .filter((q) => (q.theme ?? "Sans thème") === theme)
                      .map((q) => (
                        <li key={q.id} className="row">
                          <span>
                            « {q.text} »{q.author && <span className="tiny muted"> — {q.author}</span>}
                          </span>
                          <QuoteRemove id={q.id} label={q.text.slice(0, 60)} />
                        </li>
                      ))}
                  </ul>
                </section>
              ))}
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
