import Link from "next/link";
import { ListenButton } from "@/components/assistant/chat";
import { Empty } from "@/components/hud";
import { formatDayLong } from "@/components/format";
import { BRIEFING_LABELS, listBriefings, type BriefingKind } from "@/domains/assistant/briefings";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Textes de SYLAS" };

const TYPES: Record<string, BriefingKind> = { matin: "morning", revue: "weekly_review", digest: "newsletter_digest", hub: "hub_weekly" };
const RULES: Record<BriefingKind, string> = {
  morning: "briefing-du-matin",
  weekly_review: "revue-du-dimanche",
  newsletter_digest: "digest-newsletters",
  hub_weekly: "point-hebdo-hub",
};

/**
 * Les textes rédigés par SYLAS : briefings du matin, revues du dimanche,
 * digests des newsletters, points hebdo du méga hub. Chacun vient d'une
 * automatisation, avec son horaire et son interrupteur.
 */
export default async function TextsPage({ searchParams }: { searchParams: Promise<{ type?: string }> }) {
  await requireOwnerPage();
  const { type } = await searchParams;
  const slug = type && TYPES[type] ? type : "matin";
  const kind = TYPES[slug]!;
  const texts = await listBriefings(getPool(), { kind, limit: 14 });
  return (
    <div className="stack">
      <div>
        <Link className="lnk" href="/assistant">
          ← Assistant
        </Link>
        <h1 className="page-title">Textes de SYLAS</h1>
        <p className="page-intro">
          Écrits par Claude à partir de tes données, sans aucun outil d&apos;action.{" "}
          <Link href={`/automatisations#${RULES[kind]}`}>Horaire et interrupteur de « {BRIEFING_LABELS[kind]} »</Link>.
        </p>
      </div>
      <nav className="tabs" aria-label="Types de textes">
        {Object.entries(TYPES).map(([key, value]) => (
          <Link key={key} href={`/assistant/textes?type=${key}`} aria-current={key === slug ? "page" : undefined}>
            {BRIEFING_LABELS[value]}
          </Link>
        ))}
      </nav>
      {texts.length === 0 ? (
        <section className="panel">
          <Empty>Aucun texte de ce type pour l&apos;instant.</Empty>
        </section>
      ) : (
        texts.map((t) => (
          <article key={t.id} className="panel" aria-labelledby={`texte-${t.id}`}>
            <h2 id={`texte-${t.id}`} className="lbl">
              <span>
                ◢{" "}
                {t.periodStart === t.periodEnd
                  ? formatDayLong(t.periodStart)
                  : `Du ${formatDayLong(t.periodStart)} au ${formatDayLong(t.periodEnd)}`}
              </span>
              <ListenButton text={t.content} />
            </h2>
            <div className="prose">{t.content}</div>
          </article>
        ))
      )}
    </div>
  );
}
