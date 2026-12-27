import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { ForgetWatch } from "@/components/spaces/forget-watch";
import { memberStreameo } from "@/domains/streameo/shared-streameo";
import { allowsSpace } from "@/lib/spaces";
import { localDate } from "@/lib/time";
import { withMemberScope } from "@/lib/db/member-scope";
import { getPool } from "@/server/runtime";
import { requireMemberSpace } from "@/server/session";

export const metadata = { title: "Streameo" };

/**
 * Espace « Streameo » d'un proche (lot 16) : la reprise et l'historique des
 * profils qu'Alex lui a reliés. En écriture, il peut oublier une lecture.
 */
export default async function SharedStreameoPage() {
  const { session, grants } = await requireMemberSpace("streameo");
  const data = await withMemberScope(getPool(), session.userId, (db) => memberStreameo(db, session.userId));
  const canForget = allowsSpace(grants, "streameo", "write");

  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link href="/proches">← Mes espaces</Link>
        </p>
        <h1 className="page-title">Streameo</h1>
        <p className="page-intro">
          {data.profiles.length === 0
            ? "Alex n'a pas encore relié de profil Streameo à ton compte."
            : `Ton profil : ${data.profiles.join(", ")}.`}
          {data.streameoUrl && (
            <>
              {" "}
              <a href={data.streameoUrl} target="_blank" rel="noreferrer noopener">
                Ouvrir Streameo
              </a>
            </>
          )}
        </p>
      </div>
      {data.profiles.length > 0 && (
        <div className="g">
          <Panel id="reprendre" title="Reprendre" aside={<b>{data.resume.length}</b>} span={6}>
            {data.resume.length === 0 ? (
              <Empty>Rien à reprendre.</Empty>
            ) : (
              <ul className="list" style={{ gap: 10 }}>
                {data.resume.map((w) => (
                  <li key={w.id} className="row">
                    <span className="stack" style={{ gap: 2 }}>
                      {w.url ? (
                        <a href={w.url} target="_blank" rel="noreferrer noopener">
                          {w.label}
                        </a>
                      ) : (
                        <span>{w.label}</span>
                      )}
                      <span className="tiny mono muted">
                        {w.progress !== null ? `${w.progress} % vu` : "commencé"}
                        {data.profiles.length > 1 ? ` · ${w.profileName}` : ""}
                      </span>
                    </span>
                    {canForget && <ForgetWatch id={w.id} label={w.label} />}
                  </li>
                ))}
              </ul>
            )}
          </Panel>
          <Panel id="historique" title="Déjà vus" aside={<b>{data.history.length}</b>} span={6}>
            {data.history.length === 0 ? (
              <Empty>Aucun visionnage fini pour l&apos;instant.</Empty>
            ) : (
              <ul className="list" style={{ gap: 10 }}>
                {data.history.map((w) => (
                  <li key={`${w.id}-${w.finishedOn!.toISOString()}`} className="row">
                    <span>{w.label}</span>
                    <span className="tiny mono muted">{formatDay(localDate(w.finishedOn!))}</span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
