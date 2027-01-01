import { getAiSettings } from "@/ai/settings";
import { IdentityReadingToggle } from "@/components/documents/identity-reading";
import Link from "@/components/link";
import { formatAgo } from "@/components/format";
import { Panel, StatusDot } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { PaperlessConnectForm } from "@/components/documents/document-forms";
import { isRecentAuth } from "@/lib/auth/owner";
import { listContexts } from "@/lib/contexts/contexts";
import { publicUrl } from "@/lib/env";
import { formatSize } from "@/domains/documents/format";
import { vaultUsage } from "@/domains/documents/documents";
import { PAPERLESS_CONNECTOR_ID } from "@/connectors/documents-accounts";
import { getConnector } from "@/connectors/store";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Documents — réglages" };

/**
 * Réglages du module Documents : brancher Paperless-ngx (sur le NAS, profil
 * Docker « documents »), état du coffre chiffré, Raccourci « Range ce ticket ».
 */
export default async function DocumentsSettingsPage() {
  const session = await requireOwnerPage();
  const pool = getPool();
  const [connector, contexts, usage] = await Promise.all([
    getConnector(pool, PAPERLESS_CONNECTOR_ID),
    listContexts(pool),
    vaultUsage(pool),
  ]);
  const ai = await getAiSettings(pool);
  const recent = isRecentAuth(session.sessionCreatedAt);
  const status = !connector
    ? null
    : connector.status === "ok"
      ? "ok"
      : connector.status === "needs_auth" || connector.status === "error"
        ? "critical"
        : ("unknown" as const);
  // Même domaine que SYLAS, port 8010 (Caddy) ; `URL` remplace un port déjà présent au lieu d'en ajouter un second.
  const paperlessUrl = new URL(publicUrl().origin);
  paperlessUrl.port = "8010";
  const suggested = paperlessUrl.origin;

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Documents</h1>
        <p className="page-intro">
          Deux rangements : le coffre chiffré de SYLAS (papiers d&apos;identité, documents de santé) et Paperless-ngx sur le NAS (factures,
          contrats, garanties, avec OCR et classement). Pas à pas : docs/runbooks/installer-paperless.md.
        </p>
      </div>
      <SettingsStage stage="etat">
        <Panel id="coffre" title="Coffre chiffré" span={12}>
          <ul className="list" style={{ gap: 6 }}>
            <li className="row">
              <span>Documents</span>
              <span className="mono">{usage.count}</span>
            </li>
            <li className="row">
              <span>Taille totale</span>
              <span className="mono">{usage.bytes ? formatSize(usage.bytes) : "—"}</span>
            </li>
          </ul>
          <p className="tiny soft" style={{ marginTop: 12 }}>
            Chaque fichier est chiffré (AES-256-GCM) avec la clé de SYLAS, dans la base et donc dans chaque sauvegarde. Sans la clé
            (Bitwarden), une sauvegarde ne rend aucun fichier lisible.
          </p>
        </Panel>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel
          id="paperless"
          title="Paperless-ngx"
          span={12}
          aside={
            connector && status ? (
              <StatusDot status={status} label={connector.status === "needs_auth" ? "À réautoriser" : undefined} />
            ) : undefined
          }
        >
          {connector && (
            <p className="tiny mono muted" style={{ marginBottom: 12 }}>
              Branché · dernière lecture réussie {formatAgo(connector.last_success_at?.toISOString() ?? null)}
              {connector.last_error && ` · ${connector.last_error}`} · <Link href="/reglages/connecteurs">Connecteurs</Link>
            </p>
          )}
          {recent ? (
            <PaperlessConnectForm suggestedPublicUrl={suggested} contexts={contexts.map((c) => ({ id: c.id, label: c.label }))} />
          ) : (
            <div className="stack">
              <p className="tiny soft">
                {connector ? "Changer le jeton" : "Brancher Paperless"} demande une confirmation de moins de 30 minutes.
              </p>
              <ReconfirmIdentity />
            </div>
          )}
        </Panel>
        <Panel id="raccourci" title="Raccourci « Range ce ticket »" span={12}>
          <p className="tiny soft">
            Une photo de ticket ou de garantie depuis l&apos;iPhone, rangée en un geste : jeton de portée « Documents » et mode
            d&apos;emploi dans <Link href="/reglages/raccourcis#range-ce-ticket">Réglages › Raccourcis iOS</Link>.
          </p>
        </Panel>
      </SettingsStage>
      <SettingsStage stage="comportement">
        <Panel id="lecture" title="Lecture par Claude" span={12}>
          <div className="stack" style={{ gap: 8 }}>
            <p className="tiny soft">
              Un document déposé en PDF est lu par Claude (résumé, dates, échéance proposée). Seul son texte part, après masquage des
              numéros sensibles. Une photo ou un scan ne part jamais ; un document de santé non plus.
            </p>
            {recent || ai.readIdentityDocuments ? <IdentityReadingToggle enabled={ai.readIdentityDocuments} /> : <ReconfirmIdentity />}
            <p className="tiny muted">
              Coché : le texte de tes papiers d&apos;identité en PDF part chez Anthropic pour proposer leur date d&apos;expiration. Le
              numéro national, le numéro de carte et le numéro de passeport sont masqués avant l&apos;envoi ; ton nom, ta date de naissance
              et ton adresse, non. Décoché : ils restent au coffre et la date se tape à la main.
            </p>
          </div>
        </Panel>
      </SettingsStage>
    </div>
  );
}
