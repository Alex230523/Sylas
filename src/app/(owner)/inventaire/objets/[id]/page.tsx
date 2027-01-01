import { Fragment } from "react";
import { DialogButton } from "@/components/add-menu";
import { ReceiptFill } from "@/components/inventory/receipt-fill";
import { LodgingSelect } from "@/components/inventory/lodging-controls";
import { listLodgings, lodgingOf } from "@/domains/inventory/lodgings";
import Link from "@/components/link";
import { notFound } from "next/navigation";
import { Empty, Panel } from "@/components/hud";
import { formatDay, formatDayYear } from "@/components/format";
import { PlaceItem } from "@/components/inventory/library-panels";
import { ImageUpload, LinkPicker, LoanForm, LoanReturn, ObjectForm, RemoveButton, UnlinkButton } from "@/components/inventory/forms";
import { localDate } from "@/lib/time";
import { listPeople } from "@/domains/crm/people";
import { CATEGORIES } from "@/domains/documents/format";
import { formatCents } from "@/domains/finances/format";
import { SITES } from "@/domains/homestead/plan-format";
import { categoryGroups, listCategories } from "@/domains/inventory/categories";
import { OBJECT_CATEGORIES, WARRANTY_LABELS, warrantyState } from "@/domains/inventory/format";
import { furnitureOfObject, placesOf, shelfTargets } from "@/domains/inventory/library";
import { listLoans } from "@/domains/inventory/loans";
import { documentCandidates, getObject, objectDocuments, objectPlaces, objectPurchase } from "@/domains/inventory/objects";
import { equipmentForObject, EQUIPMENT_LABELS } from "@/domains/sport/equipment";
import { formatKm } from "@/domains/sport/format";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Objet" };

/** Un objet : fiche, photo, facture et garantie (Documents), achat (Finances), prêts. */
export default async function ObjectPage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const { id } = await params;
  const pool = getPool();
  const object = await getObject(pool, id);
  if (!object) notFound();
  const today = localDate();
  const [lodging, lodgings] = await Promise.all([lodgingOf(pool, id), listLodgings(pool)]);
  const [places, documents, candidates, purchase, loans, people, tree, shelfPlaces, asFurniture, homeTargets, homesteadTargets] =
    await Promise.all([
      objectPlaces(pool),
      objectDocuments(pool, id),
      documentCandidates(pool),
      objectPurchase(pool, id, today),
      listLoans(pool, { itemId: id }),
      listPeople(pool, { sort: "name" }),
      listCategories(pool),
      placesOf(pool, id),
      furnitureOfObject(pool, id),
      shelfTargets(pool, "home"),
      shelfTargets(pool, "homestead"),
    ]);
  // Plan unique 39 : le matériel de sport que cet objet est, s'il est relié (kilométrage lu dans Sport, jamais recopié ici).
  const sportEquipment = await equipmentForObject(pool, id);
  const targets = { home: homeTargets, homestead: homesteadTargets };
  const linkedDocs = new Set(documents.map((d) => d.id));
  const open = loans.find((l) => !l.returnedOn);
  const warranty = warrantyState(object.warrantyUntil, today);
  const categoryLabel = (c: string) => CATEGORIES[c as keyof typeof CATEGORIES] ?? c;

  // La fiche en clair : seulement ce qui est noté. Le formulaire s'ouvre par « Modifier la fiche ».
  const size = (cm: number | null) => (cm === null ? "?" : String(cm).replace(".", ","));
  const facts = (
    [
      ["Pièce", object.room],
      ["Collection", object.collection],
      ["Marque", object.brand],
      ["Modèle", object.model],
      ["Numéro de série", object.serial],
      ["Quantité", object.quantity > 1 ? String(object.quantity) : null],
      [
        "Mesures (L × H × P)",
        object.widthCm !== null || object.heightCm !== null || object.depthCm !== null
          ? `${size(object.widthCm)} × ${size(object.heightCm)} × ${size(object.depthCm)} cm`
          : null,
      ],
      ["Acheté le", object.purchasedOn ? formatDayYear(object.purchasedOn) : null],
      ["Prix d'achat", object.priceCents !== null ? formatCents(object.priceCents) : null],
      ["Valeur pour l'assurance", object.valueCents !== null ? formatCents(object.valueCents) : null],
      ["Garantie jusqu'au", object.warrantyUntil ? formatDayYear(object.warrantyUntil) : null],
    ] as [string, string | null][]
  ).filter((fact): fact is [string, string] => Boolean(fact[1]));

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/inventaire/objets">Objets</Link> / {object.room ?? "Sans pièce"}
        </p>
        <h1 className="page-title detail-title">{object.name}</h1>
        <p className="soft">
          {object.categoryPath ?? OBJECT_CATEGORIES[object.category]}
          {object.fragile ? " · fragile" : ""}
          {[object.brand, object.model].filter(Boolean).length ? ` · ${[object.brand, object.model].filter(Boolean).join(" ")}` : ""}
          {" · "}
          <span data-tone={warranty === "ending" || warranty === "expired" ? "warning" : undefined}>
            {WARRANTY_LABELS[warranty]}
            {object.warrantyUntil ? ` (${formatDay(object.warrantyUntil)})` : ""}
          </span>
        </p>
      </div>
      <div className="g">
        <Panel id="fiche" title="Fiche" span={8}>
          {facts.length === 0 ? (
            <Empty>Rien de noté sur la fiche : pièce, marque, prix, garantie… « Modifier la fiche » les ajoute.</Empty>
          ) : (
            <dl className="facts">
              {facts.map(([label, value]) => (
                <Fragment key={label}>
                  <dt>{label}</dt>
                  <dd>{value}</dd>
                </Fragment>
              ))}
            </dl>
          )}
          {object.notes && <p className="soft">{object.notes}</p>}
          <div className="cluster" style={{ marginTop: 12 }}>
            <DialogButton label="Modifier la fiche" title="Modifier la fiche" subtitle={object.name} wide>
              <ObjectForm
                // Un ticket lu remplit des champs : la fiche se remonte pour les montrer.
                key={[object.purchasedOn, object.priceCents, object.brand, object.model, object.serial, object.warrantyUntil].join("|")}
                object={{
                  id: object.id,
                  name: object.name,
                  notes: object.notes,
                  category: object.category,
                  categoryId: object.categoryId,
                  widthCm: object.widthCm,
                  heightCm: object.heightCm,
                  depthCm: object.depthCm,
                  fragile: object.fragile,
                  room: object.room,
                  collection: object.collection,
                  brand: object.brand,
                  model: object.model,
                  serial: object.serial,
                  quantity: object.quantity,
                  purchasedOn: object.purchasedOn,
                  price: object.priceCents === null ? null : object.priceCents / 100,
                  value: object.valueCents === null ? null : object.valueCents / 100,
                  warrantyUntil: object.warrantyUntil,
                }}
                categories={categoryGroups(tree)}
                rooms={places.rooms}
                collections={places.collections}
              />
            </DialogButton>
          </div>
          <div style={{ marginTop: 12, maxWidth: 320 }}>
            <LodgingSelect itemId={object.id} name={object.name} value={lodging} lodgings={lodgings} />
          </div>
        </Panel>
        <Panel id="photo" title="Photo" span={4}>
          <div className="stack">
            {object.hasPhoto ? (
              // eslint-disable-next-line @next/next/no-img-element -- image servie par SYLAS
              <img className="photo" src={`/api/inventaire/objets/${object.id}/photo`} alt={`Photo de « ${object.name} »`} />
            ) : (
              <Empty>Pas de photo : utile en cas de sinistre.</Empty>
            )}
            <ImageUpload
              path={`/api/inventaire/objets/${object.id}/photo`}
              label="Prendre ou choisir une photo"
              hasImage={object.hasPhoto}
            />
          </div>
        </Panel>
        <Panel id="emplacements" title="Emplacements" span={12}>
          <ul className="list" style={{ gap: 8 }}>
            {(["home", "homestead"] as const).map((site) => {
              const furniture = asFurniture.find((f) => f.site === site);
              const place = shelfPlaces.find((p) => p.site === site);
              return (
                <li key={site} className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                  <span className="inline-links">
                    <b>{SITES[site]}</b> :{" "}
                    {furniture ? (
                      <>
                        c&apos;est le meuble <Link href={`/inventaire/bibliotheque/meuble/${furniture.id}`}>{furniture.name}</Link>
                        {furniture.roomName ? ` (${furniture.roomName})` : ""}
                      </>
                    ) : place ? (
                      <>
                        <Link href={`/inventaire/bibliotheque/meuble/${place.furnitureId}`}>{place.furnitureName}</Link>
                        {place.roomName ? ` (${place.roomName})` : ""} · {place.shelf}, rang {place.position + 1}
                      </>
                    ) : (
                      <span className="muted">pas encore rangé</span>
                    )}
                  </span>
                  {!furniture && !place && targets[site].length > 0 && (
                    <PlaceItem itemId={object.id} title={`${object.name} (${SITES[site]})`} targets={targets[site]} />
                  )}
                </li>
              );
            })}
          </ul>
          <p className="tiny muted" style={{ marginTop: 8 }}>
            Un meuble de valeur (une commode, une table ancienne) peut être cet objet : dans le plan 3D, choisis le meuble puis « C&apos;est
            un objet de l&apos;inventaire ».
          </p>
        </Panel>
        <Panel id="documents" title="Facture et garantie" aside={<b>{documents.length}</b>} span={6}>
          {documents.length === 0 ? (
            <Empty>
              Aucun document relié. Range d&apos;abord le ticket ou la facture dans Documents, puis relie-le ici : « Remplir la fiche » le
              fera lire (PDF seulement) et complétera les champs vides.
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {documents.map((d) => (
                <li key={d.id} className="row" style={{ flexWrap: "wrap" }}>
                  <span>
                    <Link href={`/documents/${d.id}`}>{d.title}</Link>
                    <span className="tiny soft"> · {categoryLabel(d.category)}</span>
                  </span>
                  <span className="cluster">
                    <ReceiptFill objectId={object.id} documentId={d.id} title={d.title} />
                    <UnlinkButton path={`/api/inventaire/objets/${object.id}/documents/${d.id}`} label={d.title} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          <LinkPicker
            path={`/api/inventaire/objets/${object.id}/documents`}
            field="documentId"
            label="Document des Documents"
            button="Relier"
            options={candidates
              .filter((c) => !linkedDocs.has(c.id))
              .map((c) => ({ id: c.id, label: `${c.title} (${categoryLabel(c.category)})` }))}
          />
        </Panel>
        <Panel id="achat" title="Achat" span={6}>
          {purchase.linked.length === 0 ? (
            <Empty>Aucune transaction reliée.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {purchase.linked.map((t) => (
                <li key={t.itemId} className="row">
                  <span>
                    {t.title} <span className="tiny soft">· {formatDay(t.bookedOn)}</span>
                  </span>
                  <span className="cluster">
                    <span className="mono tiny">{formatCents(Math.abs(t.amountCents))}</span>
                    <UnlinkButton path={`/api/inventaire/objets/${object.id}/achat/${t.itemId}`} label={t.title} />
                  </span>
                </li>
              ))}
            </ul>
          )}
          <LinkPicker
            path={`/api/inventaire/objets/${object.id}/achat`}
            field="transactionId"
            label="Transaction proche de l'achat"
            button="Relier"
            options={purchase.suggestions.map((t) => ({
              id: t.itemId,
              label: `${t.title} · ${t.bookedOn} · ${formatCents(Math.abs(t.amountCents))}`,
            }))}
          />
        </Panel>
        {sportEquipment && (
          <Panel id="sport" title="Matériel de sport" span={12}>
            <p className="coverage-note">
              {EQUIPMENT_LABELS[sportEquipment.kind]} suivi dans <Link href="/sport/materiel">Sport › Matériel</Link> :{" "}
              <b>{formatKm(sportEquipment.km)}</b>, {sportEquipment.sessions} séance{sportEquipment.sessions > 1 ? "s" : ""}
              {sportEquipment.retiredAt ? " (retiré)" : ""}.
            </p>
          </Panel>
        )}

        <Panel id="pret" title="Prêt" span={8}>
          {open ? (
            <div className="cluster">
              <span>
                {open.direction === "out" ? `Prêté à ${open.personName}` : `Emprunté à ${open.personName}`} le {formatDay(open.lentOn)}
                {open.dueOn ? `, retour prévu le ${formatDay(open.dueOn)}` : ""}.
              </span>
              <LoanReturn loanId={open.id} label={object.name} />
            </div>
          ) : (
            <DialogButton label="Noter un prêt" title="Noter un prêt" subtitle={object.name} wide>
              <LoanForm itemId={object.id} people={people.map((p) => ({ id: p.id, label: p.displayName }))} today={today} />
            </DialogButton>
          )}
        </Panel>
        <Panel id="actions" title="Actions" span={4}>
          <RemoveButton
            path={`/api/inventaire/objets/${object.id}`}
            label="Retirer l'objet"
            confirm="Retirer cet objet de l'inventaire ?"
            then="/inventaire/objets"
          />
        </Panel>
      </div>
    </div>
  );
}
