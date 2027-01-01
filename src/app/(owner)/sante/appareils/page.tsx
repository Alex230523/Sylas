import Link from "@/components/link";
import { formatDay, formatTime } from "@/components/format";
import { AddMenu, DialogButton } from "@/components/add-menu";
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
import { listObjects } from "@/domains/inventory/objects";
import { MEASURES, OBSERVATION_KINDS } from "@/domains/health/catalog";
import { COMPAT_CHECKED_ON, DEVICE_COMPAT, EVIDENCE_LABELS } from "@/domains/health/device-compat";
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
    readObservations(pool, keyring, { from: addDays(today, -729), to: today }),
  ]);
  const origins = summarizeOrigins(observations);
  // Lien vers l'inventaire : lu d'ici seulement ; la page de l'objet ne dit rien de la santé.
  const inventory = await listObjects(pool);
  const linked = new Map(inventory.map((o) => [o.id, o]));
  const objectOptions = inventory
    .map((o) => ({ id: o.id, label: [o.name, [o.brand, o.model].filter(Boolean).join(" ")].filter(Boolean).join(" · ") }))
    .sort((a, b) => a.label.localeCompare(b.label, "fr"));
  // ADR 0065 : les mesures pour lesquelles un appareil peut faire foi (une tension se lit prise par prise : pas de valeur du jour).
  const authorityKinds = OBSERVATION_KINDS.filter((kind) => kind !== "blood_pressure").map((kind) => ({
    kind,
    label: MEASURES[kind].label,
  }));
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
          <AddMenu
            entries={[
              {
                id: "appareil",
                label: "Noter un appareil",
                title: "Noter un appareil",
                wide: true,
                content: <DeviceForm origins={named.map((o) => o.origin)} kinds={authorityKinds} objects={objectOptions} />,
              },
            ]}
          />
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
                  {d.inventoryItemId && (
                    <p className="tiny">
                      {linked.get(d.inventoryItemId) ? (
                        <>
                          Dans l&apos;inventaire :{" "}
                          <Link href={`/inventaire/objets/${d.inventoryItemId}`}>{linked.get(d.inventoryItemId)!.name}</Link>
                          {linked.get(d.inventoryItemId)!.warrantyUntil
                            ? ` · garantie jusqu'au ${formatDay(linked.get(d.inventoryItemId)!.warrantyUntil!)}`
                            : ""}
                          .
                        </>
                      ) : (
                        "L'objet relié n'est plus dans l'inventaire."
                      )}
                    </p>
                  )}
                  {d.authoritativeFor.length > 0 && (
                    <p className="tiny">Fait foi pour : {d.authoritativeFor.map((k) => MEASURES[k].label.toLowerCase()).join(", ")}.</p>
                  )}
                  {d.notes && <p className="tiny">{d.notes}</p>}
                  <div className="cluster">
                    <DialogButton label="Modifier" hidden={` : ${d.alias}`} title={d.alias} wide>
                      <div className="stack">
                        <DeviceForm device={d} origins={named.map((o) => o.origin)} kinds={authorityKinds} objects={objectOptions} />
                        <div>
                          <DeleteRecordButton
                            url={`/api/medical/devices/${d.id}`}
                            label={`la fiche « ${d.alias} » (ses mesures restent)`}
                          />
                        </div>
                      </div>
                    </DialogButton>
                  </div>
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

      <section className="panel stack" aria-labelledby="t-compat">
        <h2 id="t-compat" className="lbl">
          <span>Avant d&apos;acheter : ce que disent les marques</span>
          <b>{DEVICE_COMPAT.length}</b>
        </h2>
        <p className="tiny soft">
          Relevé le {formatDay(COMPAT_CHECKED_ON)} dans les sources citées. Ce ne sont pas des essais : aucun de ces appareils n&apos;a été
          branché à SYLAS, et une marque peut changer ses conditions. Ce qui n&apos;a pas pu être vérifié est dit tel quel.
        </p>
        <ul className="list" style={{ gap: 14 }}>
          {DEVICE_COMPAT.map((c) => (
            <li key={c.id} className="stack" style={{ gap: 4 }}>
              <div>
                <strong>
                  {c.brand} · {c.model}
                </strong>
              </div>
              <p className="tiny">
                Vers Apple Santé, parmi ce que SYLAS lit :{" "}
                {c.viaAppleHealth.kinds.length
                  ? `${c.viaAppleHealth.kinds.map((k) => MEASURES[k].label.toLowerCase()).join(", ")} (${EVIDENCE_LABELS[c.viaAppleHealth.evidence]})`
                  : "non vérifié"}
                .
              </p>
              <p className="tiny">Reste dans l&apos;application : {c.staysInApp}</p>
              <p className="tiny">Coût récurrent : {c.recurringCost}</p>
              <ul className="tiny soft" style={{ paddingLeft: 18 }}>
                {c.notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
              <p className="tiny">
                Sources :{" "}
                {c.sources.map((source, index) => (
                  <span key={source.url}>
                    {index > 0 ? " · " : ""}
                    <a className="lnk" href={source.url} target="_blank" rel="noreferrer noopener">
                      {source.label}
                    </a>
                  </span>
                ))}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
