import type { ProjectThread } from "@/domains/messages/threads";
import { ProjectCommunication } from "./project-communication";
import Link from "@/components/link";
import { CATEGORIES } from "@/domains/documents/format";
import { sinceVisitParts } from "@/domains/business/project-card";
import { ROADMAP_LABELS, ROADMAP_NOTE_TITLE } from "@/domains/business/project-overview";
import { BarChart } from "../charts/bar-chart";
import { Empty } from "../hud";
import { formatAgo, formatDay } from "../format";
import { localDate } from "@/lib/time";
import type { ProjectWindowData } from "@/server/project-window";

/**
 * Les blocs ajoutés à la fenêtre d'un projet le 24 décembre 2026 : « Depuis ta dernière visite », la santé
 * technique, la feuille de route, les versements par mois, et les listes des onglets Mails et Documents.
 * Chacun ne montre que ce que SYLAS sait : un bloc sans donnée le dit ou ne s'affiche pas.
 */

const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

export function SinceVisitBlock({ data }: { data: ProjectWindowData }) {
  const parts = data.sinceVisit ? sinceVisitParts(data.sinceVisit) : [];
  return (
    <section aria-labelledby="pw-since" className="pw-section pw-since">
      <h3 id="pw-since">Depuis ta dernière visite</h3>
      {!data.sinceVisit ? (
        <p className="tiny soft">Première visite : rien à comparer pour l&apos;instant.</p>
      ) : parts.length === 0 ? (
        <p className="tiny soft">Rien de neuf depuis {formatAgo(data.sinceVisit.seenAt)}.</p>
      ) : (
        <>
          <ul className="pw-since-list">
            {parts.map((part) => (
              <li key={part}>{part}</li>
            ))}
          </ul>
          <p className="tiny soft">Dernière visite {formatAgo(data.sinceVisit.seenAt)}.</p>
        </>
      )}
    </section>
  );
}

export function TechBlock({ data }: { data: ProjectWindowData }) {
  return (
    <section aria-labelledby="pw-tech" className="pw-section">
      <h3 id="pw-tech">Santé technique</h3>
      <dl className="pw-tech">
        {data.tech.map((line) => (
          <div key={line.key} data-tone={line.tone}>
            <dt>{line.label}</dt>
            <dd>
              {line.href ? (
                line.href.startsWith("/") ? (
                  <Link href={line.href}>{line.value}</Link>
                ) : (
                  <a href={line.href} target="_blank" rel="noopener noreferrer">
                    {line.value}
                    <span className="sr"> (nouvel onglet)</span>
                  </a>
                )
              ) : (
                line.value
              )}
              {line.detail && <span className="tiny soft"> · {line.detail}</span>}
            </dd>
          </div>
        ))}
      </dl>
      <p className="tiny soft">
        Ce que SYLAS lit lui-même (méga hub, GitHub). La disponibilité et les sauvegardes n&apos;y sont pas : aucune application ne les
        envoie.
      </p>
    </section>
  );
}

export function RoadmapBlock({ data, id }: { data: ProjectWindowData; id: string }) {
  const roadmap = data.roadmap;
  return (
    <section aria-labelledby={id} className="pw-section">
      <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
        <h3 id={id}>Feuille de route</h3>
        {roadmap && (
          <Link className="tiny" href={`/notes/${roadmap.noteId}`}>
            Modifier la note
          </Link>
        )}
      </div>
      {!roadmap ? (
        <p className="tiny soft">
          Pas encore de feuille de route. Écris une <Link href={`/notes?projet=${data.context.id}`}>note de ce projet</Link> intitulée «{" "}
          {ROADMAP_NOTE_TITLE} », avec trois titres (« En cours », « Livré », « Idées ») et une liste sous chacun : elle s&apos;affichera
          ici.
        </p>
      ) : roadmap.items.length === 0 ? (
        <Empty>La note existe, mais aucune ligne n&apos;est sous un titre « En cours », « Livré » ou « Idées ».</Empty>
      ) : (
        <ul className="pw-roadmap">
          {roadmap.items.map((item, i) => (
            <li key={`${item.state}-${i}`} data-state={item.state}>
              <span>{item.title}</span>
              <span className="pw-state" data-tone={item.state === "done" ? "progress" : item.state === "doing" ? "wait" : undefined}>
                {ROADMAP_LABELS[item.state]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

export function PayoutMonthsBlock({ data }: { data: ProjectWindowData }) {
  const months = data.payoutMonths!;
  return (
    <section aria-labelledby="pw-payout-months" className="pw-section">
      <h3 id="pw-payout-months">Versements, mois par mois</h3>
      {months.every((m) => m.totalEur === 0) ? (
        <p className="tiny soft">Aucun versement noté sur les douze derniers mois.</p>
      ) : (
        <BarChart
          title="Brut versé par mois, douze derniers mois"
          unitLabel="Brut versé"
          format={(v) => EUR.format(v)}
          bars={months.map((m) => ({ label: m.label, longLabel: `${m.label} ${m.month.slice(0, 4)}`, value: m.totalEur }))}
        />
      )}
      <p className="tiny soft">Les versements notés à la main dans « Ce que {data.context.label} me rapporte », en brut.</p>
    </section>
  );
}

/** L'onglet Communication (V7 MSG5, étape 15B) : liens vers chaque fil ; les échanges restent dans Mails et Messages. */
export function CommunicationBlock({ data }: { data: ProjectWindowData }) {
  const { threads } = data;
  return (
    <ProjectCommunication
      parts={[
        ...(data.mails ? [{ id: "mails", label: "Mails", count: data.mailsTotal, content: <MailsBlock data={data} /> }] : []),
        ...(threads
          ? [
              {
                id: "discussions",
                label: "Discussions",
                count: threads.directTotal,
                content: (
                  <ThreadsBlock data={data} id="pw-discussions" title="Discussions" list={threads.direct} total={threads.directTotal} />
                ),
              },
              {
                id: "groupes",
                label: "Groupes",
                count: threads.groupsTotal,
                content: <ThreadsBlock data={data} id="pw-groupes" title="Groupes" list={threads.groups} total={threads.groupsTotal} />,
              },
            ]
          : []),
      ]}
    />
  );
}

function ThreadsBlock({
  data,
  id,
  title,
  list,
  total,
}: {
  data: ProjectWindowData;
  id: string;
  title: string;
  list: ProjectThread[];
  total: number;
}) {
  return (
    <section aria-labelledby={id} className="pw-section">
      <h3 id={id}>
        {title} ({total})
      </h3>
      {list.length === 0 ? (
        <Empty>Aucune conversation de ce type dans ce projet.</Empty>
      ) : (
        <ul className="pw-notes">
          {list.map((t) => (
            <li key={t.id}>
              <Link href={`/messages?fil=${t.id}`}>{t.title}</Link>
              {t.unread > 0 && (
                <span className="chip">
                  {t.unread} non lu{t.unread > 1 ? "s" : ""}
                </span>
              )}
              <span className="tiny soft pw-note-excerpt">
                {t.platform}
                {t.at && ` · ${formatDay(localDate(new Date(t.at)))}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="tiny">
        <Link href={`/messages?projet=${encodeURIComponent(data.context.id)}`}>Toutes les conversations de {data.context.label}</Link>
      </p>
    </section>
  );
}

function MailsBlock({ data }: { data: ProjectWindowData }) {
  const mails = data.mails!;
  const all = `/mails?vue=tout&casquette=${encodeURIComponent(data.context.id)}`;
  return (
    <section aria-labelledby="pw-mails" className="pw-section">
      <h3 id="pw-mails">Mails rangés dans ce projet ({data.mailsTotal})</h3>
      {mails.length === 0 ? (
        <Empty>Aucun mail rangé dans ce projet.</Empty>
      ) : (
        <ul className="pw-notes">
          {mails.map((m) => (
            <li key={m.mailId}>
              <Link href={`${all}&fil=${m.mailId}`}>{m.subject || "(sans objet)"}</Link>
              {m.unread && <span className="chip">Non lu</span>}
              <span className="tiny soft pw-note-excerpt">
                {m.from} · {formatDay(localDate(new Date(m.receivedAt)))}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="tiny">
        <Link href={all}>Tous les mails de {data.context.label}</Link>
      </p>
    </section>
  );
}

export function DocumentsBlock({ data }: { data: ProjectWindowData }) {
  const documents = data.documents!;
  const all = `/documents?contexte=${encodeURIComponent(data.context.id)}`;
  return (
    <section aria-labelledby="pw-documents" className="pw-section">
      <h3 id="pw-documents">Documents rangés dans ce projet ({data.documentsTotal})</h3>
      {documents.length === 0 ? (
        <Empty>Aucun document rangé dans ce projet.</Empty>
      ) : (
        <ul className="pw-notes">
          {documents.map((d) => (
            <li key={d.id}>
              <Link href={`/documents/${d.id}`}>{d.title}</Link>
              <span className="tiny soft pw-note-excerpt">
                {CATEGORIES[d.category as keyof typeof CATEGORIES] ?? d.category}
                {d.day && ` · ${formatDay(d.day)}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="tiny">
        <Link href={all}>Tous les documents de {data.context.label}</Link>
      </p>
    </section>
  );
}
