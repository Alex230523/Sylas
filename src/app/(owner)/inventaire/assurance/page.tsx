import { ObjectTabs } from "@/components/inventory/object-tabs";
import { Empty } from "@/components/hud";
import { formatDay } from "@/components/format";
import { PrintButton } from "@/components/print-button";
import { localDate } from "@/lib/time";
import { formatCents } from "@/domains/finances/format";
import { insuranceTotals, insuredValue, OBJECT_CATEGORIES } from "@/domains/inventory/format";
import { listObjects } from "@/domains/inventory/objects";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Inventaire pour l'assurance" };

/**
 * Inventaire pour l'assurance (lot 8) : une page faite pour être imprimée ou
 * enregistrée en PDF (« Imprimer » du navigateur) et donnée à l'assureur après
 * un sinistre — chaque objet par pièce, sa valeur, sa date d'achat, son numéro
 * de série et sa photo, avec les totaux. Aucune donnée ne part ailleurs.
 */
export default async function InsurancePage() {
  await requireOwnerPage();
  const objects = await listObjects(getPool());
  const totals = insuranceTotals(objects);
  const today = localDate();
  const rooms = totals.rooms.map((r) => ({ ...r, objects: objects.filter((o) => (o.room?.trim() || "Sans pièce") === r.room) }));

  return (
    <div className="stack dossier">
      <div className="no-print">
        <ObjectTabs current="assurance" />
      </div>
      <div className="cluster" style={{ justifyContent: "space-between" }}>
        <div>
          <h1 className="page-title">Inventaire pour l&apos;assurance</h1>
          <p className="page-intro">
            Établi le {formatDay(today)} · {objects.length} objet{objects.length > 1 ? "s" : ""} · valeur totale{" "}
            {formatCents(totals.totalCents)}
          </p>
        </div>
        <div className="no-print">
          <PrintButton label="Imprimer ou enregistrer en PDF" />
        </div>
      </div>
      {totals.unvalued > 0 && (
        <p className="alert no-print" data-tone="warning" role="status">
          {totals.unvalued} objet{totals.unvalued > 1 ? "s n'ont" : " n'a"} ni prix ni valeur : complète-les pour un inventaire juste.
        </p>
      )}
      {objects.length === 0 ? (
        <Empty>Aucun objet dans l&apos;inventaire.</Empty>
      ) : (
        rooms.map((room) => (
          <section key={room.room} className="dossier-block" aria-label={room.room}>
            <h2 className="mono tiny" style={{ letterSpacing: "0.08em" }}>
              {room.room} · {formatCents(room.valueCents)}
            </h2>
            <div className="table-wrap" tabIndex={0} role="group" aria-label={`Tableau : Objets de la pièce « ${room.room} »`}>
              {/* Mêmes largeurs de colonnes pour chaque pièce : la liste imprimée se lit d'un seul coup d'œil. */}
              <table className="table" style={{ tableLayout: "fixed" }}>
                <caption className="sr">Objets de la pièce « {room.room} »</caption>
                <colgroup>
                  <col style={{ width: 88 }} />
                  <col style={{ width: "32%" }} />
                  <col style={{ width: "28%" }} />
                  <col />
                  <col />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Photo</th>
                    <th scope="col">Objet</th>
                    <th scope="col">Marque, modèle, série</th>
                    <th scope="col">Acheté le</th>
                    <th scope="col">Valeur</th>
                  </tr>
                </thead>
                <tbody>
                  {room.objects.map((o) => (
                    <tr key={o.id}>
                      <td>
                        {o.hasPhoto ? (
                          // eslint-disable-next-line @next/next/no-img-element -- image servie par SYLAS
                          <img src={`/api/inventaire/objets/${o.id}/photo`} alt="" width={64} height={64} className="thumb" />
                        ) : (
                          "—"
                        )}
                      </td>
                      <td>
                        {o.name}
                        {o.quantity > 1 ? ` (×${o.quantity})` : ""}
                        <div className="tiny soft">{o.categoryPath ?? OBJECT_CATEGORIES[o.category]}</div>
                      </td>
                      <td className="tiny">
                        {[o.brand, o.model].filter(Boolean).join(" ") || "—"}
                        {o.serial && <div className="mono">S/N {o.serial}</div>}
                      </td>
                      <td className="mono tiny">{o.purchasedOn ? formatDay(o.purchasedOn) : "—"}</td>
                      <td className="mono">{o.valueCents !== null || o.priceCents !== null ? formatCents(insuredValue(o)) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ))
      )}
      <p className="tiny soft">
        Valeur : la valeur notée pour l&apos;assurance, sinon le prix d&apos;achat. Les factures sont dans Documents.
      </p>
    </div>
  );
}
