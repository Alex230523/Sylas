import Link from "next/link";
import { formatDay, formatTime } from "@/components/format";
import { Empty } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { DeleteRecordButton } from "@/components/health/forms";
import { DeviceForm, EraseOriginButton } from "@/components/health/device-forms";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { RECENT_AUTH_SECONDS } from "@/lib/auth/config";
import { addDays, localDate } from "@/lib/time";
import {
  DEVICE_CATEGORIES,
  DEVICE_PATHS,
  DEVICE_STATUS_LABELS,
  deviceStatus,
  listDevices,
  summarizeOrigins,
  type OriginSummary,
} from "@/domains/health/devices";
import { readObservations } from "@/domains/health/observations";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Appareils de santé" };

const ENTRY = { apple_health: "Apple Santé", garmin: "Garmin", file: "Fichier importé", manual: "Saisie à la main" } as const;

const kindsText = (o: OriginSummary) =>
  o.kinds.map((k) => `${k.label.toLowerCase()} (${k.count}, dernière le ${formatDay(k.lastDay)})`).join(" · ");

/**
 * Appareils de santé (lot B) : les fiches qu'Alex tient sur ses appareils et,
 * à côté, ce qui est réellement reçu par provenance. Zone santé : une fiche dit
 * quel appareil il possède. Rien ici ne branche un appareil.
 */
export default async function DevicesPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  if (!isRecentAuth(session.sessionCreatedAt)) {
    return (
      <div className="stack">
        <div>
          <h1 className="page-title">Appareils de santé</h1>
          <p className="page-intro">
            Zone protégée : tes appareils ne s&apos;affichent qu&apos;après une confirmation de moins de 30 minutes.
          </p>
        </div>
        <section className="panel" aria-labelledby="zone-protegee">
          <h2 id="zone-protegee" className="lbl">
            <span>Reconfirmer ton identité</span>
          </h2>
          <ReconfirmIdentity />
        </section>
      </div>
    );
  }
  await audit(pool, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "appareils" } });
  const keyring = getKeyring();
  const today = localDate();
  const [devices, observations] = await Promise.all([
    listDevices(pool, keyring),
    readObservations(pool, keyring, { from: addDays(today, -729), to: today, limit: 20_000 }),
  ]);
  const origins = summarizeOrigins(observations);
  const named = origins.filter((o): o is OriginSummary & { origin: string } => o.origin !== null && o.source !== "manual");
  const closesAt = new Date(session.sessionCreatedAt.getTime() + RECENT_AUTH_SECONDS * 1000);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Appareils de santé</h1>
          <p className="page-intro">
            Zone ouverte jusqu&apos;à <span className="mono">{formatTime(closesAt)}</span>. Tes fiches d&apos;appareils et, à côté, ce que
            SYLAS reçoit vraiment. Une fiche est une note : elle ne branche rien.
          </p>
        </div>
        <div className="cluster">
          <Link className="lnk" href="/sante/mesures">
            ← Mesures
          </Link>
          <Link className="lnk" href="/sante/mesures/import">
            Importer un fichier →
          </Link>
          <Link className="lnk" href="/reglages/sport">
            Brancher Apple Santé →
          </Link>
        </div>
      </div>

      <section className="panel stack" aria-labelledby="t-fiches">
        <h2 id="t-fiches" className="lbl">
          <span>Mes appareils</span>
          <b>{devices.length}</b>
        </h2>
        {devices.length === 0 ? (
          <Empty>Aucun appareil noté. Ajoute ceux que tu utilises : SYLAS dira pour chacun ce qu&apos;il reçoit, ou rien.</Empty>
        ) : (
          <ul className="list" style={{ gap: 14 }}>
            {devices.map((d) => {
              const { status, received } = deviceStatus(d, origins);
              return (
                <li key={d.id} className="stack" style={{ gap: 6 }}>
                  <div className="row" style={{ flexWrap: "wrap" }}>
                    <span>
                      <strong>{d.alias}</strong>{" "}
                      <span className="tiny soft">
                        · {DEVICE_CATEGORIES[d.category]}
                        {d.brand || d.model ? ` · ${[d.brand, d.model].filter(Boolean).join(" ")}` : ""}
                      </span>
                    </span>
                    <span className="tiny">{DEVICE_STATUS_LABELS[status]}</span>
                  </div>
                  <p className="tiny soft">
                    Chemin noté : {DEVICE_PATHS[d.path]}.{" "}
                    {received
                      ? `Reçu sous le nom « ${received.origin} » : ${kindsText(received)}.`
                      : d.origin
                        ? `Rien reçu sous le nom « ${d.origin} » sur deux ans.`
                        : "Pas encore relié à un nom reçu."}
                    {d.recurringCost
                      ? ` Coût récurrent : ${d.recurringCost}${d.renewsOn ? `, prochaine échéance le ${formatDay(d.renewsOn)}` : ""}.`
                      : ""}
                  </p>
                  {d.notes && <p className="tiny">{d.notes}</p>}
                  <details>
                    <summary className="tiny" style={{ cursor: "pointer" }}>
                      Modifier<span className="sr"> : {d.alias}</span>
                    </summary>
                    <div className="stack" style={{ marginTop: 8 }}>
                      <DeviceForm device={d} origins={named.map((o) => o.origin)} />
                      <div>
                        <DeleteRecordButton url={`/api/medical/devices/${d.id}`} label={`la fiche « ${d.alias} » (ses mesures restent)`} />
                      </div>
                    </div>
                  </details>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="panel stack" aria-labelledby="t-recu">
        <h2 id="t-recu" className="lbl">
          <span>Ce qui est reçu, par provenance</span>
          <b>{origins.length}</b>
        </h2>
        <p className="tiny soft">
          D&apos;après les observations gardées sur deux ans. Le nom est celui que la source donne à l&apos;appareil ou à son application ;
          « appareil non précisé » quand elle n&apos;en donne pas.
        </p>
        {origins.length === 0 ? (
          <Empty>Aucune observation reçue pour l&apos;instant.</Empty>
        ) : (
          <ul className="list" style={{ gap: 10 }}>
            {origins.map((o) => (
              <li key={`${o.source}-${o.origin ?? ""}`} className="stack" style={{ gap: 4 }}>
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <span>
                    {ENTRY[o.source]}
                    {o.source === "manual" ? "" : ` · ${o.origin ?? "appareil non précisé"}`}
                  </span>
                  <span className="mono tiny">
                    {o.count} mesure{o.count > 1 ? "s" : ""} · dernière le {formatDay(o.lastDay)}
                  </span>
                </div>
                <p className="tiny soft">{kindsText(o)}</p>
                {o.origin && o.source !== "manual" && (
                  <div>
                    <EraseOriginButton source={o.source} origin={o.origin} count={o.count} />
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="panel stack" aria-labelledby="t-ajouter">
        <h2 id="t-ajouter" className="lbl">
          <span>Noter un appareil</span>
        </h2>
        <DeviceForm origins={named.map((o) => o.origin)} />
      </section>

      <section className="panel stack" aria-labelledby="t-chemins">
        <h2 id="t-chemins" className="lbl">
          <span>Ce que SYLAS sait lire aujourd&apos;hui</span>
        </h2>
        <ul className="list" style={{ gap: 6 }}>
          <li>
            <strong>Par Apple Santé</strong> (l&apos;application de l&apos;appareil y écrit, Health Auto Export envoie) : séances, sommeil,
            VFC, pouls au repos, pas, énergie active, VO2 max, poids, graisse corporelle, masse maigre, IMC, taille, tour de taille,
            tension, saturation en oxygène, fréquence respiratoire.
          </li>
          <li>
            <strong>Par l&apos;API personnelle de Garmin</strong> : Body Battery et VFC de la nuit.
          </li>
          <li>
            <strong>Par saisie</strong> : poids, graisse, masse maigre, tour de taille, taille, tension, saturation, fréquence respiratoire.
          </li>
          <li>
            <strong>Par fichier CSV</strong> (<Link href="/sante/mesures/import">Importer un fichier</Link>) : les mêmes, plus masse
            musculaire, masse musculaire squelettique, masse minérale osseuse, eau corporelle, métabolisme de base et indice de graisse
            viscérale.
          </li>
          <li>
            <strong>Pas encore</strong> : mesures par membre, connexion directe à une marque.
          </li>
        </ul>
        <p className="tiny soft">
          Aucun appareil n&apos;a été testé avec SYLAS : seul « Des mesures reçues » sur une fiche prouve qu&apos;un appareil arrive. Ce
          qu&apos;une application écrit dans Apple Santé dépend de la marque et se vérifie dans l&apos;app Santé de l&apos;iPhone.
        </p>
      </section>
    </div>
  );
}
