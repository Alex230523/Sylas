import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { plantChoices } from "@/components/homestead/choices";
import { PlantForm, RemoveButton } from "@/components/homestead/forms";
import { localDate } from "@/lib/time";
import { GARDEN_ACTIONS, gardenWork, label, MONTHS, PLANT_STATUSES, type GardenAction } from "@/domains/homestead/format";
import { listPlants } from "@/domains/homestead/plants";
import { listSpaces } from "@/domains/homestead/spaces";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Potager" };

const MARK: Record<GardenAction, string> = { sow: "S", plant: "P", harvest: "R" };

/**
 * Calendrier potager (lot 7) : chaque plante sur les douze mois (S semis,
 * P plantation, R récolte), le travail du mois, et les plantes elles-mêmes.
 * La règle « Calendrier potager » en tire une tâche par geste au début du mois.
 */
export default async function GardenPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [plants, spaces] = await Promise.all([listPlants(pool), listSpaces(pool)]);
  const month = Number(localDate().slice(5, 7));
  const work = gardenWork(plants, month);
  const choices = plantChoices(spaces.map((s) => ({ id: s.id, label: s.name })));

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Potager</h1>
          <p className="page-intro">Quand semer, planter et récolter. Au début de chaque mois, SYLAS en fait des tâches.</p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter",
              label: "Ajouter une plante",
              title: "Ajouter une plante",
              wide: true,
              content: <PlantForm choices={choices} />,
            },
          ]}
        />
      </div>
      <div className="g">
        <Panel id="ce-mois" title={`En ${MONTHS[month - 1]}`} span={4}>
          {(Object.keys(GARDEN_ACTIONS) as GardenAction[]).every((a) => work[a].length === 0) ? (
            <Empty>Rien à faire ce mois-ci d&apos;après tes plantes.</Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {(Object.keys(GARDEN_ACTIONS) as GardenAction[])
                .filter((a) => work[a].length)
                .map((a) => (
                  <li key={a}>
                    <strong>{GARDEN_ACTIONS[a].verb}</strong> : {work[a].map((p) => p.name).join(", ")}
                  </li>
                ))}
            </ul>
          )}
        </Panel>
        <Panel id="calendrier" title="Calendrier" aside={<b>{plants.length}</b>} span={8}>
          {plants.length === 0 ? (
            <Empty>Aucune plante : ajoute-en une, ou importe la base « Plantes et arbre » de Notion.</Empty>
          ) : (
            <div
              className="table-wrap"
              tabIndex={0}
              role="group"
              aria-label="Tableau : Calendrier potager : S semis, P plantation, R récolte"
            >
              <table className="table garden">
                <caption className="sr">Calendrier potager : S semis, P plantation, R récolte</caption>
                <thead>
                  <tr>
                    <th scope="col">Plante</th>
                    {MONTHS.map((m, i) => (
                      <th key={m} scope="col" aria-current={i + 1 === month ? "date" : undefined}>
                        <abbr title={m}>{m.slice(0, 3)}</abbr>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {plants.map((p) => (
                    <tr key={p.id}>
                      <th scope="row">
                        {p.name}
                        <span className="tiny muted"> · {label(PLANT_STATUSES, p.status)}</span>
                      </th>
                      {MONTHS.map((m, i) => {
                        const marks = (["sow", "plant", "harvest"] as GardenAction[]).filter((a) =>
                          (a === "sow" ? p.sowMonths : a === "plant" ? p.plantMonths : p.harvestMonths).includes(i + 1),
                        );
                        return (
                          <td key={m} className="mono" data-current={i + 1 === month || undefined}>
                            {marks.length ? (
                              <>
                                <span aria-hidden="true">{marks.map((a) => MARK[a]).join("")}</span>
                                <span className="sr">{marks.map((a) => GARDEN_ACTIONS[a].verb).join(", ")}</span>
                              </>
                            ) : (
                              ""
                            )}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
        <Panel id="plantes" title="Plantes" span={12}>
          {plants.length === 0 ? (
            <Empty>La liste est vide.</Empty>
          ) : (
            <ul className="list" style={{ gap: 10 }}>
              {plants.map((p) => (
                <li key={p.id}>
                  <details>
                    <summary className="row">
                      <span>{p.name}</span>
                      <span className="mono tiny">{label(PLANT_STATUSES, p.status)}</span>
                    </summary>
                    <div className="stack" style={{ marginTop: 8 }}>
                      <PlantForm
                        choices={choices}
                        plant={{
                          id: p.id,
                          name: p.name,
                          notes: p.notes,
                          cycle: p.cycle,
                          difficulty: p.difficulty,
                          status: p.status,
                          sowMonths: p.sowMonths,
                          plantMonths: p.plantMonths,
                          harvestMonths: p.harvestMonths,
                          exposure: p.exposure,
                          uses: p.uses,
                          spaceId: p.spaceId,
                        }}
                      />
                      <div>
                        <RemoveButton
                          path={`/api/homestead/plantes/${p.id}`}
                          label={`Retirer « ${p.name} »`}
                          confirm={`Retirer « ${p.name} » ?`}
                        />
                      </div>
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
