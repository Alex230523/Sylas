import type { CSSProperties } from "react";
import Link from "next/link";
import { formatDay } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { EquipmentActions, EquipmentForm, MaintenanceActions, MaintenanceForm } from "@/components/sport/progress-editors";
import { SportTabs } from "@/components/sport/tabs";
import { localDate } from "@/lib/time";
import { EQUIPMENT_LABELS, listEquipment } from "@/domains/sport/equipment";
import { formatKm } from "@/domains/sport/format";
import { listStravaGear } from "@/domains/sport/strava";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Matériel" };

const STATE = {
  ok: { tone: undefined, label: "à jour" },
  soon: { tone: "warning", label: "bientôt" },
  due: { tone: "critical", label: "à faire" },
} as const;

/**
 * Matériel (lot 5) : vélos et chaussures, leurs kilomètres (comptés sur les
 * séances de SYLAS) et leur entretien. Le compteur de Strava, s'il est
 * branché, s'affiche à côté pour comparer, sans être gardé.
 */
export default async function EquipmentPage() {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const [equipment, stravaGear] = await Promise.all([listEquipment(pool), listStravaGear(pool)]);
  const gearOptions = stravaGear.map((g) => ({ id: g.id, label: `${g.name} (${EQUIPMENT_LABELS[g.kind].toLowerCase()})` }));

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Matériel</h1>
        <p className="page-intro">
          Les kilomètres se comptent sur tes séances (le vélo par défaut reçoit les sorties à vélo, les chaussures par défaut les courses).
          Quand un entretien arrive à son intervalle, une tâche te le rappelle ; la cocher remet le compteur à zéro.
        </p>
      </div>
      <SportTabs current="/sport/materiel" />
      <div className="g">
        {equipment.length === 0 && (
          <Panel id="vide" title="Matériel" span={12}>
            <Empty>
              Aucun matériel suivi. Ajoute ton vélo (avec son compteur actuel) puis les entretiens à suivre : chaîne, pneus, révision.
            </Empty>
          </Panel>
        )}
        {equipment.map((e) => {
          const strava = e.stravaGearId ? stravaGear.find((g) => g.id === e.stravaGearId) : null;
          return (
            <Panel
              key={e.id}
              id={`materiel-${e.id}`}
              title={e.name}
              span={6}
              aside={
                <b>
                  {EQUIPMENT_LABELS[e.kind]}
                  {e.isDefault ? " · par défaut" : ""}
                </b>
              }
            >
              <div className="stack">
                <p className="big">
                  {formatKm(e.km)}
                  <small>
                    {" "}
                    {e.sessions} séance{e.sessions > 1 ? "s" : ""}
                    {e.initialKm > 0 ? `, départ à ${formatKm(e.initialKm)}` : ""}
                  </small>
                </p>
                {strava && <p className="tiny soft">Compteur Strava : {formatKm(strava.distanceM / 1000)} (affiché seulement).</p>}
                {e.maintenance.length === 0 ? (
                  <p className="tiny soft">Aucun entretien suivi.</p>
                ) : (
                  <ul className="list" style={{ gap: 12 }}>
                    {e.maintenance.map((m) => (
                      <li key={m.id} className="stack" style={{ gap: 4 }}>
                        <div className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                          <span>
                            {m.label}{" "}
                            <span className="mono tiny" data-tone={STATE[m.state].tone}>
                              {STATE[m.state].label.toUpperCase()}
                            </span>
                          </span>
                          <MaintenanceActions id={m.id} label={`${m.label} (${e.name})`} />
                        </div>
                        <div
                          className="bar"
                          role="img"
                          aria-label={`${Math.min(100, Math.round((m.sinceKm / m.intervalKm) * 100))} % de l'intervalle`}
                        >
                          <span style={{ "--value": `${Math.min(100, Math.round((m.sinceKm / m.intervalKm) * 100))}%` } as CSSProperties} />
                        </div>
                        <p className="tiny soft">
                          {formatKm(m.sinceKm)} depuis le {formatDay(m.lastDoneOn)} sur {formatKm(m.intervalKm)}
                          {m.remainingKm > 0 ? ` · encore ${formatKm(m.remainingKm)}` : ` · ${formatKm(-m.remainingKm)} de retard`}
                          {m.taskItemId && (
                            <>
                              {" · "}
                              <Link href={`/taches/${m.taskItemId}`}>tâche de rappel</Link>
                            </>
                          )}
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
                <MaintenanceForm equipmentId={e.id} equipmentName={e.name} today={today} />
                <EquipmentActions
                  equipment={{
                    id: e.id,
                    kind: e.kind,
                    name: e.name,
                    initialKm: e.initialKm,
                    isDefault: e.isDefault,
                    stravaGearId: e.stravaGearId,
                  }}
                  stravaGear={gearOptions}
                />
              </div>
            </Panel>
          );
        })}
        <Panel id="ajouter" title="Ajouter du matériel" span={12}>
          <EquipmentForm stravaGear={gearOptions} />
        </Panel>
      </div>
    </div>
  );
}
