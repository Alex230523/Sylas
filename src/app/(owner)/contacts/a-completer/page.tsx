import Link from "@/components/link";
import { CompletionQueue } from "@/components/crm/completion-queue";
import { listQueue, QUEUE_FILTERS, type QueueFilter } from "@/domains/crm/completion";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "À compléter" };
export const dynamic = "force-dynamic";

/**
 * Communication V7, étape 08B : la file « À compléter » (C8) et la qualité du carnet (C12). Une question courte
 * par fiche, avec le fait qui la motive et sa source ; rien n'est envoyé au contact, rien ne part vers iCloud sans
 * réponse, personne n'est archivé pour son silence.
 */
export default async function CompletionPage({ searchParams }: { searchParams: Promise<{ filtre?: string }> }) {
  await requireOwnerPage();
  const { filtre } = await searchParams;
  const filter = QUEUE_FILTERS.find((f) => f.id === filtre)?.id as QueueFilter | undefined;
  const view = await listQueue(getPool(), { filter, limit: 60 });
  const current = QUEUE_FILTERS.find((f) => f.id === filter);

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / à compléter
        </p>
        <h1 className="page-title">À compléter</h1>
        <p className="page-intro">
          Quelques questions sur tes fiches, les plus récentes d&apos;abord. Rien n&apos;est envoyé aux personnes, et une fiche iCloud ne
          change que si tu réponds.
        </p>
      </div>

      <nav aria-label="Filtres de la file">
        <ul className="cluster" style={{ listStyle: "none", margin: 0, padding: 0 }}>
          <li>
            <Link className="chip" href="/contacts/a-completer" aria-current={!filter ? "page" : undefined}>
              Tout <b>{view.total}</b>
            </Link>
          </li>
          {QUEUE_FILTERS.map((f) => (
            <li key={f.id}>
              <Link className="chip" href={`/contacts/a-completer?filtre=${f.id}`} aria-current={filter === f.id ? "page" : undefined}>
                {f.label} <b>{view.counts[f.id]}</b>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      <section className="panel" aria-labelledby="file-questions">
        <h2 id="file-questions" className="lbl">
          <span>{current?.label ?? "Toutes les questions"}</span>
          <b>{filter ? view.counts[filter] : view.total}</b>
        </h2>
        <CompletionQueue
          items={view.items}
          label={current?.label ?? "Questions à traiter"}
          empty={filter ? "Rien à traiter dans ce filtre." : "Rien à compléter : le carnet est à jour."}
        />
      </section>
      <p className="tiny muted">
        Une question traitée ne revient qu&apos;avec un élément nouveau. « Plus tard » la repose dans une semaine ; « Ne plus demander »
        vaut pour la fiche et ce genre de question. Les doublons se fusionnent champ par champ dans{" "}
        <Link href="/contacts/doublons">l&apos;écran des doublons</Link>.
      </p>
    </div>
  );
}
