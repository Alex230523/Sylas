import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { EntityControls } from "@/components/home/controls";
import { homeAssistantStatus } from "@/connectors/home-accounts";
import { sharedHome } from "@/domains/home/shared-home";
import { allowsSpace } from "@/lib/spaces";
import { withMemberScope } from "@/lib/db/member-scope";
import { getPool } from "@/server/runtime";
import { requireMemberSpace } from "@/server/session";

export const metadata = { title: "Maison" };

/**
 * Espace « Maison » d'un proche (lot 16) : les lumières, le chauffage, les
 * volets et les lecteurs, pièce par pièce, avec la température. En écriture,
 * le proche les pilote ; jamais une serrure, l'alarme, une porte ni une scène.
 */
export default async function SharedHomePage() {
  const { session, grants } = await requireMemberSpace("maison");
  const pool = getPool();
  const [status, home] = await Promise.all([homeAssistantStatus(pool), withMemberScope(pool, session.userId, sharedHome)]);
  const canControl = allowsSpace(grants, "maison", "write");

  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link href="/proches">← Mes espaces</Link>
        </p>
        <h1 className="page-title">Maison</h1>
        <p className="page-intro">
          {canControl ? "Lumières, chauffage, volets et musique, pièce par pièce." : "L'état de la maison, pièce par pièce."}
        </p>
      </div>
      {!status.connected || !status.enabled ? (
        <section className="panel">
          <Empty>La maison n&apos;est pas reliée pour le moment.</Empty>
        </section>
      ) : (
        <div className="g">
          {home.sensors.length > 0 && (
            <Panel id="temperatures" title="Température et humidité" aside={<b>{home.sensors.length}</b>} span={12}>
              <ul className="list" style={{ gap: 6 }}>
                {home.sensors.map((s) => (
                  <li key={`${s.area}-${s.name}`} className="row">
                    <span>
                      {s.name}
                      {s.area ? <span className="tiny soft"> · {s.area}</span> : null}
                    </span>
                    <span className="mono tiny">{s.stateLabel}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
          {home.rooms.length === 0 && (
            <Panel id="pieces" title="Pièces" span={12}>
              <Empty>Aucun appareil partagé.</Empty>
            </Panel>
          )}
          {home.rooms.map((room, index) => (
            <Panel key={room.area} id={`piece-${index + 1}`} title={room.area} aside={<b>{room.devices.length}</b>} span={6}>
              <ul className="list" style={{ gap: 14 }}>
                {room.devices.map((d) => (
                  <li key={d.entityId} className="stack" style={{ gap: 6 }}>
                    <div className="row">
                      <span>{d.name}</span>
                      <span className="mono tiny" data-tone={d.state === "unavailable" ? "warning" : undefined}>
                        {d.stateLabel}
                      </span>
                    </div>
                    {canControl && <EntityControls entity={{ ...d, favorite: false }} endpoint="/api/espaces/maison/action" />}
                  </li>
                ))}
              </ul>
            </Panel>
          ))}
        </div>
      )}
    </div>
  );
}
