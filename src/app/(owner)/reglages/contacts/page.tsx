import { formatAgo, formatDateTime } from "@/components/format";
import { Empty, Panel, StatusDot } from "@/components/hud";
import { AddressBooksTable, ContactOutboxRetry, ContactsConnectForm } from "@/components/settings/contacts-settings";
import { listAddressBooks } from "@/domains/crm/address-books";
import { LinkedinImport } from "@/components/crm/linkedin";
import { listContactOutboxAttention } from "@/domains/crm/outbox";
import { ICLOUD_CONNECTOR_ID } from "@/connectors/calendar-accounts";
import { CONTACTS_CONNECTOR_ID } from "@/connectors/contacts-accounts";
import { listConnectors } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { DialogButton } from "@/components/add-menu";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Contacts — réglages" };

const OPERATION = { create: "Création", update: "Modification", delete: "Suppression" } as const;
const STATUS = { pending: "En attente", done: "Envoyé", conflict: "Conflit", failed: "En échec" } as const;

/** Brancher les contacts iCloud, régler les carnets, suivre les envois vers iCloud (ADR 0023). */
export default async function ContactsSettingsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [connectors, books, outbox] = await Promise.all([listConnectors(pool), listAddressBooks(pool), listContactOutboxAttention(pool)]);
  const contacts = connectors.find((c) => c.id === CONTACTS_CONNECTOR_ID);
  const calendar = connectors.find((c) => c.id === ICLOUD_CONNECTOR_ID && c.has_secrets);
  const status = !contacts
    ? null
    : contacts.status === "ok"
      ? "ok"
      : contacts.status === "needs_auth" || contacts.status === "error"
        ? "critical"
        : ("unknown" as const);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Contacts</h1>
        <p className="page-intro">
          Les contacts de l&apos;iPhone, dans les deux sens : ce que tu crées, modifies ou supprimes dans SYLAS part vers iCloud, et ce que
          tu fais sur l&apos;iPhone revient ici (toutes les 15 minutes, ou « Synchroniser maintenant » dans Connecteurs). En cas de conflit,
          la fiche d&apos;iCloud est gardée et tu es prévenu.
        </p>
      </div>
      <SettingsStage stage="etat">
        <Panel id="envois" title="Envois vers iCloud" span={12} aside={outbox.length}>
          {outbox.length === 0 ? (
            <Empty>Rien en attente, aucun conflit ni échec ces 30 derniers jours.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr">Envois en attente, en échec ou en conflit</caption>
                <thead>
                  <tr>
                    <th scope="col">Personne</th>
                    <th scope="col">Opération</th>
                    <th scope="col">État</th>
                    <th scope="col">Détail</th>
                    <th scope="col">
                      <span className="sr">Action</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {outbox.map((o) => (
                    <tr key={o.id}>
                      <td>{o.name}</td>
                      <td>{OPERATION[o.operation]}</td>
                      <td>{STATUS[o.status]}</td>
                      <td className="tiny mono muted">
                        {o.lastError ?? formatDateTime(o.createdAt)}
                        {o.attempts > 0 && ` · ${o.attempts} essai(s)`}
                      </td>
                      <td>{o.status === "failed" && <ContactOutboxRetry id={o.id} name={o.name} />}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel
          id="icloud-contacts"
          title="Contacts iCloud"
          span={6}
          aside={
            contacts && status ? (
              <StatusDot status={status} label={contacts.status === "needs_auth" ? "À réautoriser" : undefined} />
            ) : undefined
          }
        >
          {contacts && (
            <p className="tiny mono muted" style={{ marginBottom: 12 }}>
              Dernière synchronisation réussie {formatAgo(contacts.last_success_at)}
              {contacts.last_error && ` · ${contacts.last_error}`}
            </p>
          )}
          {/* Règle 8 des Réglages : le bloc dit l'état ; les identifiants se saisissent dans une fenêtre. */}
          <div className="cluster">
            <DialogButton
              label={contacts ? "Remplacer les identifiants" : "Brancher les contacts iCloud"}
              className={contacts ? "btn small" : "btn primary"}
              title="Contacts iCloud"
              wide
            >
              <ContactsConnectForm connected={Boolean(contacts)} calendarConnected={Boolean(calendar)} />
            </DialogButton>
            {!contacts && (
              <span className="tiny soft">Avec un mot de passe d&apos;application, ou celui de l&apos;agenda s&apos;il est branché.</span>
            )}
          </div>
        </Panel>
        <Panel id="carnets" title="Carnets d'adresses" span={6} aside={books.length}>
          {books.length === 0 ? (
            <Empty>Aucun carnet : branche les contacts iCloud.</Empty>
          ) : (
            <AddressBooksTable
              books={books.map((b) => ({
                id: b.id,
                displayName: b.displayName,
                syncEnabled: b.syncEnabled,
                writable: b.writable,
                isDefault: b.isDefault,
                personCount: b.personCount,
              }))}
            />
          )}
        </Panel>
        <Panel id="linkedin" title="LinkedIn" span={12}>
          <p className="tiny muted" style={{ marginBottom: 12 }}>
            Seulement le lien du profil, et seulement pour tes contacts : SYLAS ne crée aucune fiche et ne garde rien d&apos;autre du
            fichier. Sur LinkedIn : Préférences et confidentialité › Confidentialité des données › Obtenir une copie de vos données › «
            Relations ». Le lien se saisit aussi sur la fiche d&apos;une personne.
          </p>
          <LinkedinImport />
        </Panel>
      </SettingsStage>
    </div>
  );
}
