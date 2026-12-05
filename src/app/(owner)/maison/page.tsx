import Link from "next/link";
import { formatAgo, formatDay } from "@/components/format";
import { Empty, Panel, StatusDot } from "@/components/hud";
import { CancelAway, EntityControls, FavoriteToggle, RefreshHome, type EntityView } from "@/components/home/controls";
import { activeAwayPlans } from "@/domains/home/away";
import { homeSummary, listEntities } from "@/domains/home/entities";
import { byArea, controlRefusal, DOMAIN_LABELS, stateLabel, type HomeEntity } from "@/domains/home/format";
import { homeAssistantStatus } from "@/connectors/home-accounts";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { HomeTabs } from "@/components/notes/tabs";

export const metadata = { title: "Maison" };

/**
 * Maison (lot 9, ADR 0035) : les appareils de Home Assistant par pièce, les
 * scènes, les épinglés en tête, et les modes absence prévus. La page lit la
 * copie de SYLAS (relue toutes les 5 minutes) ; chaque geste part vers Home
 * Assistant et se vérifie côté serveur.
 */
function view(e: HomeEntity): EntityView {
  return {
    entityId: e.entityId,
    domain: e.domain,
    name: e.name,
    state: e.state,
    stateLabel: stateLabel(e),
    favorite: e.favorite,
    refusal: controlRefusal(e),
    brightnessPct: e.attributes.brightnessPct,
    targetTemperature: e.attributes.targetTemperature,
    minTemp: e.attributes.minTemp,
    maxTemp: e.attributes.maxTemp,
    hvacModes: e.attributes.hvacModes,
    position: e.attributes.position,
  };
}

function EntityRow({ entity }: { entity: HomeEntity }) {
  const v = view(entity);
  return (
    <li className="stack" style={{ gap: 6 }}>
      <div className="row">
        <span>
          {entity.name}
          <span className="tiny soft"> · {DOMAIN_LABELS[entity.domain] ?? entity.domain}</span>
        </span>
        <span className="mono tiny" data-tone={entity.state === "unavailable" ? "warning" : undefined}>
          {v.stateLabel}
        </span>
      </div>
      <div className="cluster" style={{ justifyContent: "space-between" }}>
        <EntityControls entity={v} />
        <FavoriteToggle entityId={entity.entityId} name={entity.name} favorite={entity.favorite} />
      </div>
    </li>
  );
}

export default async function HomePage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [status, entities, summary, plans] = await Promise.all([
    homeAssistantStatus(pool),
    listEntities(pool),
    homeSummary(pool),
    activeAwayPlans(pool, today),
  ]);
  const scenes = entities.filter((e) => e.domain === "scene");
  const favorites = entities.filter((e) => e.favorite && e.domain !== "scene");
  const sensors = entities.filter((e) => ["sensor", "binary_sensor", "weather"].includes(e.domain));
  const devices = entities.filter((e) => !["scene", "sensor", "binary_sensor", "weather"].includes(e.domain));
  const dot = !status.connected ? "unknown" : status.status === "ok" ? "ok" : status.status === "never" ? "unknown" : "critical";

  return (
    <div className="stack">
      <div className="cluster" style={{ justifyContent: "space-between" }}>
        <div>
          <h1 className="page-title">Maison</h1>
          <p className="page-intro">
            Les appareils de Home Assistant par pièce. Serrures, alarme et portes motorisées se lisent ici mais se pilotent dans Home
            Assistant.
          </p>
        </div>
        <div className="cluster">
          {status.publicUrl && (
            <a className="btn small" href={status.publicUrl} target="_blank" rel="noreferrer noopener">
              Ouvrir Home Assistant
            </a>
          )}
          {status.connected && <RefreshHome />}
        </div>
      </div>
      <HomeTabs current="/maison" />

      {!status.connected ? (
        <Panel id="brancher" title="Home Assistant">
          <Empty>
            Home Assistant n&apos;est pas encore branché. <Link href="/reglages/maison">Le brancher</Link> (runbook « Installer Home
            Assistant »).
          </Empty>
        </Panel>
      ) : (
        <div className="g">
          <Panel id="etat" title="En ce moment" aside={<StatusDot status={dot} label={status.enabled ? "Branché" : "Coupé"} />} span={4}>
            <ul className="list" style={{ gap: 6 }}>
              <li className="row">
                <span>Lumières allumées</span>
                <span className="mono">{summary.lightsOn}</span>
              </li>
              <li className="row">
                <span>Portes, fenêtres et volets ouverts</span>
                <span className="mono" data-tone={summary.openings ? "warning" : undefined}>
                  {summary.openings}
                </span>
              </li>
              {summary.temperatures.map((t) => (
                <li key={t.name} className="row">
                  <span>{t.name}</span>
                  <span className="mono">{String(t.value).replace(".", ",")} °C</span>
                </li>
              ))}
            </ul>
            <p className="tiny soft" style={{ marginTop: 8 }}>
              {summary.entities} appareils · {summary.lastSeenAt ? `lus ${formatAgo(summary.lastSeenAt)}` : "pas encore lus"}
              {status.lastError ? ` · ${status.lastError}` : ""}
            </p>
          </Panel>

          <Panel id="scenes" title="Scènes" aside={<b>{scenes.length}</b>} span={8}>
            {scenes.length === 0 ? (
              <Empty>Aucune scène dans Home Assistant.</Empty>
            ) : (
              <ul className="list" style={{ gap: 10 }}>
                {scenes.map((s) => (
                  <li key={s.entityId} className="row">
                    <span>{s.name}</span>
                    <EntityControls entity={view(s)} />
                  </li>
                ))}
              </ul>
            )}
            <p className="tiny soft" style={{ marginTop: 8 }}>
              Les scènes de la soirée Streameo et du mode absence se choisissent dans <Link href="/reglages/maison">Réglages › Maison</Link>
              .
            </p>
          </Panel>

          {favorites.length > 0 && (
            <Panel id="epingles" title="Épinglés" aside={<b>{favorites.length}</b>} span={12}>
              <ul className="list" style={{ gap: 14 }}>
                {favorites.map((e) => (
                  <EntityRow key={e.entityId} entity={e} />
                ))}
              </ul>
            </Panel>
          )}

          {byArea(devices).map((group, index) => (
            // L'identifiant d'un panneau sert à aria-labelledby : un nom de pièce (espaces, accents) n'y va pas.
            <Panel key={group.area} id={`piece-${index + 1}`} title={group.area} aside={<b>{group.entities.length}</b>} span={6}>
              <ul className="list" style={{ gap: 14 }}>
                {group.entities.map((e) => (
                  <EntityRow key={e.entityId} entity={e} />
                ))}
              </ul>
            </Panel>
          ))}

          {sensors.length > 0 && (
            <Panel id="capteurs" title="Capteurs" aside={<b>{sensors.length}</b>} span={6}>
              <ul className="list" style={{ gap: 6 }}>
                {sensors.map((e) => (
                  <li key={e.entityId} className="row">
                    <span>
                      {e.name}
                      {e.area ? <span className="tiny soft"> · {e.area}</span> : null}
                    </span>
                    <span className="mono tiny">{stateLabel(e)}</span>
                  </li>
                ))}
              </ul>
            </Panel>
          )}
        </div>
      )}

      <Panel id="absence" title="Mode absence" aside={<b>{plans.length}</b>}>
        {plans.length === 0 ? (
          <Empty>Aucun voyage en mode absence. SYLAS te le propose trois jours avant chaque départ (Assistant › À valider).</Empty>
        ) : (
          <ul className="list" style={{ gap: 10 }}>
            {plans.map((p) => (
              <li key={p.tripId} className="row">
                <span className="stack" style={{ gap: 2 }}>
                  <Link href={`/voyages/${p.tripId}`}>{p.tripTitle}</Link>
                  <span className="tiny soft">
                    Du {formatDay(p.startsOn)} au {formatDay(p.endsOn)} ·{" "}
                    {[
                      p.awayScene ? (p.awayAppliedAt ? "absence posée" : "absence au départ") : null,
                      p.backScene ? (p.backAppliedAt ? "retour posé" : "retour prévu") : null,
                      p.mailboxes.length ? `réponse automatique ${p.repliesSet.length}/${p.mailboxes.length}` : null,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </span>
                </span>
                <CancelAway tripId={p.tripId} title={p.tripTitle} />
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </div>
  );
}
