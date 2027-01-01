import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import Link from "@/components/link";
import { formatAgo, formatDateTime, formatDay } from "@/components/format";
import { Empty, Panel, StatusDot } from "@/components/hud";
import { StravaAppForm, StravaConnection } from "@/components/sport/strava-settings";
import { GarminConnectForm } from "@/components/sport/garmin-settings";
import { GARMIN_CONNECTOR_ID } from "@/connectors/garmin-accounts";
import { getConnector } from "@/connectors/store";
import { publicUrl } from "@/lib/env";
import { stravaStatus } from "@/connectors/sport-accounts";
import { METRIC_LABELS } from "@/domains/health/measures";
import { isObservationKind, MEASURES } from "@/domains/health/catalog";
import { metricCoverage } from "@/domains/health/metrics";
import { observationCoverage } from "@/domains/health/observations";
import { listReceipts } from "@/domains/sport/apple-health";
import { listCaptureTokens } from "@/domains/tasks/capture";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Réglages du sport" };

/**
 * Réglages › Sport (lot 5, ADR 0028) : Apple Santé par Health Auto Export
 * (jeton de portée « Apple Santé »), l'arrivée à la salle par un Raccourci
 * (portée « Sport »), et Strava (application d'Alex, branchement, cache de
 * 7 jours). Les jours d'entraînement sont dans Sport › Plan.
 */
export default async function SportSettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ strava?: string; erreur?: string; reconfirmer?: string }>;
}) {
  await requireOwnerPage();
  const pool = getPool();
  const { strava: stravaResult, erreur, reconfirmer } = await searchParams;
  const [strava, receipts, coverage, observed, tokens] = await Promise.all([
    stravaStatus(pool),
    listReceipts(pool, 8),
    metricCoverage(pool),
    observationCoverage(pool),
    listCaptureTokens(pool),
  ]);
  const base = publicUrl();
  const healthEndpoint = new URL("/api/capture/sante", base).href;
  const arrivalEndpoint = new URL("/api/capture/sport", base).href;
  const callback = new URL("/api/sport/strava/retour", base);
  const healthTokens = tokens.filter((t) => t.scope === "sante" && !t.revokedAt);
  const sportTokens = tokens.filter((t) => t.scope === "sport" && !t.revokedAt);
  const connector = strava.connector;
  const garmin = await getConnector(pool, GARMIN_CONNECTOR_ID);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Réglages du sport</h1>
        <p className="page-intro">
          Apple Santé est le journal durable de tes séances et de tes mesures ; ton arrivée à la salle prépare la séance ; Strava est
          seulement affiché. Les jours d&apos;entraînement et la forme du jour se règlent dans <Link href="/sport/plan">Sport › Plan</Link>.
        </p>
      </div>
      {stravaResult && (
        <p role="status" className="alert">
          Strava branché : la première lecture démarre dans la minute.
          {stravaResult === "branche-sans-materiel" ? " Sans l'accès au profil, les compteurs du matériel ne s'afficheront pas." : ""}
        </p>
      )}
      {erreur && (
        <p role="alert" className="alert" data-tone="critical">
          Branchement de Strava interrompu : {erreur}.
        </p>
      )}
      {erreur && reconfirmer && <ReconfirmIdentity label="Reconfirmer mon identité" />}

      <SettingsStage stage="branchements">
        <Panel
          id="apple-sante"
          title="Apple Santé (Health Auto Export)"
          span={12}
          aside={<b>{receipts[0] ? `reçu ${formatAgo(receipts[0].receivedAt)}` : "rien reçu"}</b>}
        >
          <div className="stack">
            <ol className="steps">
              <li>
                Créer un jeton de portée « Apple Santé » dans <Link href="/reglages/raccourcis">Réglages › Raccourcis iOS</Link>
                {healthTokens.length ? ` (${healthTokens.length} actif${healthTokens.length > 1 ? "s" : ""})` : ""}.
              </li>
              <li>
                Health Auto Export → Automatisations → « REST API » : URL <code className="mono">{healthEndpoint}</code>, format JSON,
                en-tête <code className="mono">Authorization</code> = <code className="mono">Bearer</code> + le jeton.
              </li>
              <li>
                Données : séances (sans les tracés GPS), sommeil, variabilité cardiaque, pouls au repos, poids, pas, minutes de pleine
                conscience, énergie active ; agrégées par jour ; période « 7 derniers jours ».
              </li>
              <li>Synchroniser toutes les heures. L&apos;app n&apos;envoie que quand l&apos;iPhone est déverrouillé.</li>
            </ol>
            <p className="tiny soft">
              Les mesures sont chiffrées dès leur arrivée et ne se lisent que dans <Link href="/sante/mesures">Santé › Mesures</Link>. Pas à
              pas : docs/runbooks/brancher-apple-sante.md.
            </p>
            {receipts.length === 0 ? (
              <Empty>Rien reçu pour l&apos;instant.</Empty>
            ) : (
              <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Derniers envois d'Apple Santé">
                <table className="table">
                  <caption className="sr">Derniers envois d&apos;Apple Santé</caption>
                  <thead>
                    <tr>
                      <th scope="col">Reçu</th>
                      <th scope="col" className="num">
                        Séances
                      </th>
                      <th scope="col" className="num">
                        Mesures
                      </th>
                      <th scope="col" className="num">
                        Ignoré
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {receipts.map((r) => (
                      <tr key={r.receivedAt.toISOString()}>
                        <td className="mono tiny">
                          {formatDateTime(r.receivedAt)}
                          {r.automation && <div className="muted">{r.automation}</div>}
                        </td>
                        <td className="num mono tiny">
                          {r.workoutsCreated} nouvelle{r.workoutsCreated > 1 ? "s" : ""}
                          {r.workoutsUpdated ? `, ${r.workoutsUpdated} mise${r.workoutsUpdated > 1 ? "s" : ""} à jour` : ""}
                        </td>
                        <td className="num mono tiny">{r.metricsSaved}</td>
                        <td className="num mono tiny">{r.ignored}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {receipts[0] && receipts[0].ignored > 0 && (
              <p className="tiny soft">
                Le dernier envoi n&apos;a pas tout gardé ({receipts[0].ignored}) : le nom des mesures et la raison sont dans{" "}
                <Link href="/sante/mesures#t-envois">Santé › Mesures</Link> (zone protégée).
              </p>
            )}
            {coverage.length > 0 && (
              <p className="tiny soft">
                Mesures reçues :{" "}
                {coverage
                  .map(
                    (c) =>
                      `${METRIC_LABELS[c.kind].toLowerCase()} (${c.days} jour${c.days > 1 ? "s" : ""}, dernier le ${formatDay(c.lastDay)})`,
                  )
                  .join(" · ")}
                .
              </p>
            )}
            {observed.length > 0 && (
              <p className="tiny soft">
                Observations à leur heure (sans leur valeur) :{" "}
                {observed
                  .filter((o) => isObservationKind(o.kind))
                  .map(
                    (o) =>
                      `${MEASURES[o.kind as keyof typeof MEASURES].label.toLowerCase()} (${o.count}, ${
                        o.source === "manual" ? "saisie" : o.source === "apple_health" ? "Apple Santé" : o.source
                      }, dernière le ${formatDay(o.lastDay)})`,
                  )
                  .join(" · ")}
                . Le détail est dans <Link href="/sante/mesures">Santé › Mesures</Link>.
              </p>
            )}
          </div>
        </Panel>
        <Panel
          id="arrivee"
          title="Arrivée à la salle (Raccourci)"
          span={6}
          aside={<b>{sportTokens.length ? "jeton actif" : "pas de jeton"}</b>}
        >
          <ol className="steps">
            <li>
              Créer un jeton de portée « Sport » dans <Link href="/reglages/raccourcis">Réglages › Raccourcis iOS</Link>.
            </li>
            <li>Raccourcis → Automatisation → « + » → « Arrivée » : choisir ta Basic-Fit, « Exécuter immédiatement ».</li>
            <li>
              Action « Obtenir le contenu de l&apos;URL » : URL <code className="mono">{arrivalEndpoint}</code>, méthode POST, en-tête{" "}
              <code className="mono">Authorization</code> = <code className="mono">Bearer</code> + le jeton, corps JSON avec{" "}
              <code className="mono">lieu</code> = le nom de la salle.
            </li>
            <li>
              « Obtenir la valeur du dictionnaire » pour <code className="mono">message</code>, puis « Afficher la notification ».
            </li>
          </ol>
          <p className="tiny soft" style={{ marginTop: 12 }}>
            SYLAS note une séance « à confirmer » avec la suivante de la rotation ; la séance enregistrée par ta montre la confirme seule.
            Pas à pas : docs/runbooks/raccourci-basic-fit.md.
          </p>
        </Panel>
        <Panel
          id="strava"
          title="Strava"
          span={6}
          aside={
            connector ? (
              <StatusDot
                status={
                  connector.status === "ok"
                    ? "ok"
                    : connector.status === "never"
                      ? "unknown"
                      : connector.status === "needs_auth"
                        ? "warning"
                        : "critical"
                }
                label={
                  connector.status === "ok"
                    ? `Lu ${formatAgo(connector.last_success_at)}`
                    : connector.status === "never"
                      ? "Première lecture"
                      : "À rebrancher"
                }
              />
            ) : (
              <b>non branché</b>
            )
          }
        >
          <div className="stack">
            <p className="tiny soft">
              Affichage seulement : activités des 7 derniers jours et compteurs du matériel, gardés 7 jours au plus, jamais envoyés à Claude
              ni mis dans le journal ou la recherche (règles de l&apos;API Strava). L&apos;API demande un abonnement Strava au développeur
              (toi) depuis juin 2026.
            </p>
            <ol className="steps">
              <li>
                strava.com/settings/api : créer une application ; « Authorization Callback Domain » ={" "}
                <code className="mono">{callback.hostname}</code>.
              </li>
              <li>Coller ici son Client ID et son Client Secret.</li>
              <li>« Brancher Strava », puis autoriser la lecture des activités (et du profil, pour le matériel).</li>
            </ol>
            <StravaAppForm clientId={strava.clientId} />
            {strava.appConfigured && <StravaConnection connected={Boolean(connector)} />}
            {connector?.last_error && <p className="tiny warn">{connector.last_error}</p>}
            <p className="tiny soft">Pas à pas : docs/runbooks/brancher-strava.md.</p>
          </div>
        </Panel>
        <Panel
          id="garmin"
          title="Garmin"
          span={6}
          aside={
            garmin ? (
              <StatusDot
                status={
                  garmin.status === "ok"
                    ? "ok"
                    : garmin.status === "never"
                      ? "unknown"
                      : garmin.status === "needs_auth"
                        ? "warning"
                        : "critical"
                }
                label={
                  garmin.status === "ok"
                    ? `Lu ${formatAgo(garmin.last_success_at)}`
                    : garmin.status === "needs_auth"
                      ? "Clé à remplacer"
                      : undefined
                }
              />
            ) : (
              <b>non branché</b>
            )
          }
        >
          <div className="stack">
            <p className="tiny soft">
              Séances, sommeil, pas et pouls au repos passent par Apple Santé : dans l&apos;app Garmin Connect, active le partage vers Apple
              Santé. Cette clé n&apos;apporte que la Body Battery et la variabilité cardiaque de la nuit, qu&apos;Apple Santé ne reçoit pas.
              Une seule valeur par jour : celle de Garmin passe devant pour ces deux mesures.
            </p>
            <ol className="steps">
              <li>Garmin Connect (site web) : page « Personal API Key », « Create Key », choisir la durée, copier la clé.</li>
              <li>La coller ici.</li>
            </ol>
            <GarminConnectForm connected={Boolean(garmin)} />
            {garmin?.last_error && <p className="tiny warn">{garmin.last_error}</p>}
            <p className="tiny soft">Pas à pas : docs/runbooks/brancher-garmin.md.</p>
          </div>
        </Panel>
      </SettingsStage>
    </div>
  );
}
