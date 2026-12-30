import { notFound } from "next/navigation";
import Link from "@/components/link";
import { Panel } from "@/components/hud";
import { ConsumableQr } from "@/components/inventory/consumable-qr";
import { ConsumableMoves } from "@/components/inventory/consumables";
import { consumableCount, getConsumable } from "@/domains/inventory/consumables";
import { publicUrl } from "@/lib/env";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Consommable" };
export const dynamic = "force-dynamic";

/**
 * La page d'un consommable (30/12/2026) : c'est elle qu'ouvre le QR code collé sur l'étagère. Ouvrir la page ne retire
 * rien : il faut appuyer sur « J'en entame un » (un lien ne doit jamais modifier quoi que ce soit à lui seul).
 */
export default async function ConsumablePage({ params }: { params: Promise<{ id: string }> }) {
  await requireOwnerPage();
  const consumable = await getConsumable(getPool(), (await params).id);
  if (!consumable) notFound();
  const url = `${publicUrl().origin}/inventaire/consommables/${consumable.id}`;
  const buttonEndpoint = new URL("/api/capture/consommable", publicUrl()).href;

  return (
    <div className="stack">
      <div>
        <p className="tiny">
          <Link href="/inventaire/consommables">Consommables</Link>
          {consumable.place ? ` / ${consumable.place}` : ""}
        </p>
        <h1 className="page-title detail-title">{consumable.name}</h1>
        <p className="soft" data-tone={consumable.low ? "warning" : undefined}>
          Il en reste {consumableCount(consumable.quantity, consumable.unit)}
          {consumable.low ? " : à racheter" : ""}
          {consumable.alertAt !== null ? ` · alerte à ${consumable.alertAt} ou moins` : ""}
        </p>
      </div>
      <div className="g">
        <Panel id="entamer" title="J'en entame un" span={8}>
          <div className="cluster consumable-big">
            <ConsumableMoves id={consumable.id} name={consumable.name} quantity={consumable.quantity} />
          </div>
          {consumable.quantity === 0 && <p className="tiny muted">Il n&apos;en reste plus : note d&apos;abord ce que tu as racheté.</p>}
        </Panel>
        <Panel id="qr" title="QR code à coller" span={4}>
          <ConsumableQr url={url} name={consumable.name} />
          <p className="tiny muted">
            Scanné avec l&apos;iPhone (Tailscale allumé), il ouvre cette page.{" "}
            <Link href="/inventaire/consommables/etiquettes">Imprimer toutes les étiquettes</Link>.
          </p>
        </Panel>
        <Panel id="bouton" title="Bouton physique" span={12}>
          <p className="soft">
            Un bouton connecté, une étiquette NFC ou un Raccourci peut retirer 1 sans ouvrir SYLAS. Il lui faut un jeton de portée «
            Consommables » (<Link href="/reglages/raccourcis">Réglages › Raccourcis iOS</Link>) : ce jeton ne sait rien faire d&apos;autre.
          </p>
          <p className="tiny">
            Adresse (POST) : <code className="mono">{buttonEndpoint}</code>
          </p>
          <p className="tiny">
            Corps (JSON) : <code className="mono">{JSON.stringify({ id: consumable.id })}</code>
          </p>
        </Panel>
      </div>
    </div>
  );
}
