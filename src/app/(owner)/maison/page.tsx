import Link from "next/link";
import { formatAgo, formatDay } from "@/components/format";
import { Empty, Panel, StatusDot } from "@/components/hud";
import { CancelAway, EntityControls, FavoriteToggle, LinkMeterForm, RefreshHome, type EntityView } from "@/components/home/controls";
import { activeAwayPlans } from "@/domains/home/away";
import { homeSummary, listEntities } from "@/domains/home/entities";
import { byArea, controlRefusal, DOMAIN_LABELS, stateLabel, type HomeEntity } from "@/domains/home/format";
import { homeAssistantStatus } from "@/connectors/home-accounts";
import { listParts } from "@/domains/homestead/plan";
import { listFlows } from "@/domains/homestead/plan-networks";
import { NETWORKS, networkForUnit } from "@/domains/homestead/plan-format";
import { addDays, localDate, startOfLocalDay } from "@/lib/time";
import { formatDateTime } from "@/components/format";
import { listOccurrences } from "@/domains/calendar/events";
import { listTasks } from "@/domains/tasks/tasks";
import { listContexts } from "@/lib/contexts/contexts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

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
  const [status, entities, summary, plans, parts, flows] = await Promise.all([
    homeAssistantStatus(pool),
    listEntities(pool),
    homeSummary(pool),
    activeAwayPlans(pool, today),
    listParts(pool, { site: "homestead" }),
    listFlows(pool),
  ]);
  // Plan unique 03 : Foyer (ménage, entretien, courses, routines) se gère ici, et ses rendez-vous restent dans l'agenda.
  const [contexts, occurrences, foyerTasks] = await Promise.all([
    listContexts(pool),
    listOccurrences(pool, startOfLocalDay(today), startOfLocalDay(addDays(today, 14))),
    listTasks(pool, { view: "contextes", contextId: "foyer", today, limit: 8 }),
  ]);
  const foyer = new Set(contexts.filter((c) => c.id === "foyer" || c.parent_id === "foyer").map((c) => c.id));
  const foyerEvents = occurrences.filter((o) => o.contextId && foyer.has(o.contextId) && o.status !== "cancelled").slice(0, 8);
  // Les parties où un flux peut aller : celles du terrain (pas une pièce ni un meuble).
  const planParts = parts.filter((p) => !p.parentId).map((p) => ({ id: p.id, label: p.name }));
  const partName = new Map(parts.map((p) => [p.id, p.name]));
  const linkedTo = new Map<string, string[]>();
  for (const f of flows) {
    if (!f.haEntityId) continue;
    linkedTo.set(f.haEntityId, [...(linkedTo.get(f.haEntityId) ?? []), `${NETWORKS[f.network].label} · ${partName.get(f.partId) ?? "?"}`]);
  }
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

      {foyer.size > 0 && (
        <div className="g">
          <Panel id="foyer" title="Le foyer" span={12} aside={<Link href="/courses">Liste de courses</Link>}>
            <div className="cluster" style={{ alignItems: "flex-start", gap: 24 }}>
              <div style={{ flex: "1 1 280px", minWidth: 0 }}>
                <p className="lbl tiny">Dans l&apos;agenda (14 jours)</p>
                {foyerEvents.length === 0 ? (
                  <Empty>Aucun ménage ni entretien prévu : ils viennent du calendrier « Ménage » ou de la casquette Foyer.</Empty>
                ) : (
                  <ul className="list" style={{ gap: 4 }}>
                    {foyerEvents.map((o) => (
                      <li key={`${o.eventId}-${o.start.toISOString()}`} className="row">
                        <Link href={`/agenda/evenements/${o.eventId}`}>{o.title}</Link>
                        <span className="mono tiny muted">{o.allDay ? formatDay(localDate(o.start)) : formatDateTime(o.start)}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div style={{ flex: "1 1 280px", minWidth: 0 }}>
                <p className="lbl tiny">Tâches du foyer</p>
                {foyerTasks.length === 0 ? (
                  <Empty>Aucune tâche du foyer en cours.</Empty>
                ) : (
                  <ul className="list" style={{ gap: 4 }}>
                    {foyerTasks.map((t) => (
                      <li key={t.id} className="row">
                        <Link href={`/taches/${t.id}`}>{t.title}</Link>
                        {(t.plannedOn ?? t.dueOn) && <span className="mono tiny muted">{formatDay((t.plannedOn ?? t.dueOn)!)}</span>}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          </Panel>
        </div>
      )}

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
              <ul className="list" style={{ gap: 8 }}>
                {sensors.map((e) => {
                  const network = e.domain === "sensor" ? networkForUnit(e.attributes.unit) : null;
                  const linked = linkedTo.get(e.entityId) ?? [];
                  return (
                    <li key={e.entityId} className="stack" style={{ gap: 4 }}>
                      <div className="row">
                        <span>
                          {e.name}
                          {e.area ? <span className="tiny soft"> · {e.area}</span> : null}
                        </span>
                        <span className="mono tiny">{stateLabel(e)}</span>
                      </div>
                      {linked.length > 0 && <span className="tiny soft">Relié au plan : {linked.join(", ")}</span>}
                      {network && linked.length === 0 && (
                        <details>
                          <summary className="tiny" style={{ cursor: "pointer" }}>
                            Relier au plan<span className="sr"> : {e.name}</span>
                          </summary>
                          <div style={{ marginTop: 6 }}>
                            <LinkMeterForm
                              entityId={e.entityId}
                              name={e.name}
                              network={network}
                              networkLabel={NETWORKS[network].label}
                              parts={planParts}
                            />
                          </div>
                        </details>
                      )}
                    </li>
                  );
                })}
              </ul>
            </Panel>
          )}
        </div>
      )}

      <Panel id="relier" title="Ajouter un appareil connecté">
        <ol className="stack" style={{ gap: 8, paddingLeft: "1.2em", margin: 0 }}>
          <li>
            <b>Dans Home Assistant</b> : Paramètres › Appareils et services › Ajouter une intégration (Shelly, Zigbee, compteur Linky ou P1,
            compteur d&apos;eau…), puis donne une pièce à l&apos;appareil.
          </li>
          <li>
            <b>Dans SYLAS, rien à faire</b> : la maison est relue toutes les 5 minutes (ou « Relire la maison » ci-dessus) ; l&apos;appareil
            apparaît dans sa pièce, et ses mesures dans « Capteurs ».
          </li>
          <li>
            <b>Pour l&apos;électricité ou l&apos;eau</b> : un compteur en kWh, en W ou en litres propose « Relier au plan » (ci-dessus, dans
            Capteurs). Choisis la partie du Homestead et le sens : le plan montre alors la valeur mesurée à côté de l&apos;estimation.
            Depuis le plan 3D, c&apos;est la même liste dans la fenêtre Énergie ou Eau d&apos;une partie.
          </li>
        </ol>
        <p className="tiny soft" style={{ marginTop: 8 }}>
          Une partie du plan reliée à une pièce de Home Assistant (Aperçu › zone) montre aussi ses appareils, dans sa fenêtre « Actions ».
        </p>
      </Panel>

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
