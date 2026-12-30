import Link from "@/components/link";
import { Empty } from "@/components/hud";
import { ConsumableQr } from "@/components/inventory/consumable-qr";
import { PrintButton } from "@/components/inventory/print-button";
import { listConsumables } from "@/domains/inventory/consumables";
import { publicUrl } from "@/lib/env";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Étiquettes des consommables" };
export const dynamic = "force-dynamic";

/** Les QR codes de tous les consommables, sur une feuille à imprimer et à découper (30/12/2026). */
export default async function ConsumableLabelsPage() {
  await requireOwnerPage();
  const consumables = await listConsumables(getPool());
  const origin = publicUrl().origin;

  return (
    <div className="stack dossier">
      <div className="cluster no-print" style={{ justifyContent: "space-between" }}>
        <div>
          <p className="tiny">
            <Link href="/inventaire/consommables">Consommables</Link>
          </p>
          <h1 className="page-title">Étiquettes des consommables</h1>
          <p className="page-intro">
            Un QR code par article, à coller sur l&apos;étagère ou la boîte. Scanné, il ouvre la page de l&apos;article ; « J&apos;en entame
            un » retire 1.
          </p>
        </div>
        <PrintButton />
      </div>
      {consumables.length === 0 ? (
        <Empty>Aucun consommable suivi pour l&apos;instant.</Empty>
      ) : (
        <ul className="qr-labels" aria-label="Étiquettes">
          {consumables.map((c) => (
            <li key={c.id}>
              <ConsumableQr url={`${origin}/inventaire/consommables/${c.id}`} name={c.name} />
              <strong>{c.name}</strong>
              {c.place && <span className="tiny">{c.place}</span>}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
