import Link from "@/components/link";
import { notFound } from "next/navigation";
import { formatDay } from "@/components/format";
import { DialogButton } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { elementStatuses, spaceChoices } from "@/components/homestead/choices";
import { ElementForm, RemoveButton, SpaceForm, SpendingLink } from "@/components/homestead/forms";
import { formatCents } from "@/domains/finances/format";
import { ELEMENT_STATUSES, label, monthsLabel, PLANT_STATUSES, SPACE_STATUSES, ZONES } from "@/domains/homestead/format";
import { listPlants } from "@/domains/homestead/plants";
import { listFinds } from "@/domains/homestead/finds";
import { FIND_KINDS, FIND_STATUSES } from "@/domains/homestead/finds-format";
import { getSpace, listElements, listSpaces, spaceSpending } from "@/domains/homestead/spaces";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Espace du Homestead" };

/** Un espace du Homestead : réglages, éléments à prévoir, plantes, et son financement (dépenses des Finances reliées). */
export default async function SpacePage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const space = await getSpace(pool, id);
  if (!space) notFound();
  const [elements, plants, spending, spaces, finds] = await Promise.all([
    listElements(pool, id),
    listPlants(pool, id),
    spaceSpending(pool, id),
    listSpaces(pool),
    listFinds(pool, { spaceId: id, limit: 50 }),
  ]);
  const spaceOptions = spaces.map((s) => ({ id: s.id, label: s.name }));
  const budget = space.budgetCents;
  const percent = budget ? Math.min(100, Math.round((space.spentCents / budget) * 100)) : null;

  return (
    <div className="stack">
      <p className="mono tiny muted">
        <Link href="/homestead">Homestead</Link> / phase {space.phase} / {label(SPACE_STATUSES, space.status)}
      </p>
      <h1 className="page-title">{space.name}</h1>
      <p className="cluster">
        {space.zones.map((z) => (
          <span key={z} className="chip">
            {ZONES[z].label}
          </span>
        ))}
      </p>
      <div className="g">
        <Panel id="budget" title="Financement" aside={<span className="mono">{formatCents(space.spentCents)}</span>} span={6}>
          <div className="stack">
            <p>
              {formatCents(space.spentCents)} dépensés
              {budget !== null ? ` sur ${formatCents(budget)} prévus` : " (pas de budget prévu)"}
              {space.elementsCostCents ? ` · éléments estimés à ${formatCents(space.elementsCostCents)}` : ""}
            </p>
            {percent !== null && (
              <div className="bar" role="img" aria-label={`${percent} % du budget dépensé`}>
                <span style={{ width: `${percent}%` }} />
              </div>
            )}
            {spending.linked.length > 0 && (
              <ul className="list" style={{ gap: 6 }}>
                {spending.linked.map((t) => (
                  <li key={t.itemId} className="row">
                    <span>
                      {t.title} <span className="tiny muted">· {formatDay(t.bookedOn)}</span>
                    </span>
                    <span className="cluster">
                      <span className="mono tiny">{formatCents(-t.amountCents)}</span>
                      <SpendingLink spaceId={space.id} transactionId={t.itemId} linked label={t.title} />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            {spending.suggestions.length > 0 && (
              <details>
                <summary className="btn small">Relier une dépense des 90 derniers jours ({spending.suggestions.length})</summary>
                <ul className="list" style={{ gap: 6, marginTop: 8 }}>
                  {spending.suggestions.map((t) => (
                    <li key={t.itemId} className="row">
                      <span>
                        {t.title} <span className="tiny muted">· {formatDay(t.bookedOn)}</span>
                      </span>
                      <span className="cluster">
                        <span className="mono tiny">{formatCents(-t.amountCents)}</span>
                        <SpendingLink spaceId={space.id} transactionId={t.itemId} linked={false} label={t.title} />
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </div>
        </Panel>
        <Panel id="plantes" title="Plantes" aside={<b>{plants.length}</b>} span={6}>
          {plants.length === 0 ? (
            <Empty>
              Aucune plante dans cet espace. <Link href="/homestead/potager">Potager</Link>
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {plants.map((p) => (
                <li key={p.id} className="row">
                  <span>
                    {p.name}
                    <span className="tiny muted"> · récolte {monthsLabel(p.harvestMonths)}</span>
                  </span>
                  <span className="mono tiny">{label(PLANT_STATUSES, p.status)}</span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="elements" title="Éléments à prévoir" aside={<b>{elements.length}</b>} span={6}>
          <div className="stack">
            {elements.length > 0 && (
              <ul className="list" style={{ gap: 6 }}>
                {elements.map((e) => (
                  <li key={e.id} className="row">
                    <span>{e.name}</span>
                    <span className="cluster">
                      <span className="mono tiny">
                        {label(ELEMENT_STATUSES, e.status)}
                        {e.costCents !== null ? ` · ${formatCents(e.costCents)}` : ""}
                      </span>
                      <RemoveButton
                        path={`/api/homestead/elements/${e.id}`}
                        label={`Retirer « ${e.name} »`}
                        confirm={`Retirer « ${e.name} » ?`}
                      />
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <div className="cluster">
              <DialogButton label="Ajouter un élément" className="btn small primary" title="Ajouter un élément" wide>
                <ElementForm spaces={spaceOptions} statuses={elementStatuses} defaultSpaceId={space.id} />
              </DialogButton>
            </div>
          </div>
        </Panel>
        <Panel id="trouvailles" title="Trouvailles" aside={<b>{finds.length}</b>} span={6}>
          {finds.length === 0 ? (
            <Empty>Aucune trouvaille rattachée à cet espace ou à ses éléments.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {finds.map((f) => (
                <li key={f.id} className="row">
                  <span>
                    {f.url ? (
                      <a href={f.url} rel="noreferrer noopener" target="_blank">
                        {f.title}
                        <span className="sr"> (nouvel onglet)</span>
                      </a>
                    ) : (
                      f.title
                    )}
                    {f.site && <span className="tiny muted"> · {f.site}</span>}
                  </span>
                  <span className="mono tiny">
                    {f.kind ? FIND_KINDS[f.kind] : ""} · {FIND_STATUSES[f.status]}
                  </span>
                </li>
              ))}
            </ul>
          )}
          <p className="tiny" style={{ marginTop: 8 }}>
            <Link href={`/homestead/trouvailles?espace=${space.id}`}>Chercher dans les trouvailles de l&apos;espace</Link>
          </p>
        </Panel>
        <Panel id="reglages" title="Modifier l'espace" span={6}>
          <div className="stack">
            <div className="cluster">
              <DialogButton label="Modifier l'espace" title={`Modifier « ${space.name} »`} wide>
                <SpaceForm
                  choices={spaceChoices}
                  space={{
                    id: space.id,
                    name: space.name,
                    notes: space.notes,
                    zones: space.zones,
                    status: space.status,
                    priority: space.priority,
                    phase: space.phase,
                    budget: space.budgetCents === null ? null : space.budgetCents / 100,
                  }}
                />
              </DialogButton>
            </div>
            <div>
              <RemoveButton
                path={`/api/homestead/espaces/${space.id}`}
                label="Retirer l'espace"
                confirm={`Retirer « ${space.name} » ?`}
                then="/homestead"
              />
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}
