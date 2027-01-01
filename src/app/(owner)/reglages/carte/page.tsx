import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { Panel, StatusDot } from "@/components/hud";
import { mapDirectory } from "@/lib/env";
import { mapSetup, type CheckState } from "@/domains/travel/map-setup";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Réglages · Fond de carte" };
export const dynamic = "force-dynamic";

/**
 * Réglages › Fond de carte (atlas, lot 10) : l'installation guidée du fond de
 * carte hors ligne. La page dit ce que SYLAS trouve dans le dossier, fichier
 * par fichier, et donne les gestes à faire sur la machine. SYLAS ne télécharge
 * rien lui-même : aucune requête cartographique ne part sans Alex.
 */
const DOT: Record<CheckState, "ok" | "warning" | "critical"> = { ok: "ok", warning: "warning", missing: "warning", invalid: "critical" };
const STATE_LABELS: Record<CheckState, string> = { ok: "OK", warning: "À revoir", missing: "Absent", invalid: "À refaire" };

export default async function MapSetupPage() {
  await requireOwnerPage();
  const setup = await mapSetup(mapDirectory());
  const inDocker = setup.directory === "/carte";
  const todo = setup.checks.filter((c) => c.fix);

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Fond de carte</h1>
        <p className="page-intro">
          La carte des Voyages ne demande rien à Internet : son fond est un fichier posé sur ta machine (le Mac suffit, pas besoin du NAS),
          avec ses polices et ses icônes. Cette page regarde le dossier et te dit ce qui manque. SYLAS ne télécharge rien lui-même : les
          gestes ci-dessous se font dans le Terminal.
        </p>
      </div>
      <SettingsStage stage="etat">
        <Panel
          id="etat"
          title="Ce que SYLAS trouve"
          aside={
            <StatusDot
              status={setup.ready ? (todo.length ? "warning" : "ok") : "warning"}
              label={setup.ready ? (todo.length ? "Utilisable, à revoir" : "Prêt") : "À installer"}
            />
          }
          span={12}
        >
          <p className="tiny soft" style={{ margin: "0 0 8px" }}>
            Dossier : <code className="mono">{setup.directory ?? "non réglé"}</code>
            {inDocker && (
              <>
                {" "}
                — vu de SYLAS dans Docker ; sur la machine, c&apos;est <code className="mono">deploy/data/carte</code> (sur ton Mac :{" "}
                <code className="mono">~/Sylas/app/deploy/data/carte</code>).
              </>
            )}
          </p>
          <ul className="list" style={{ gap: 10 }} aria-label="Fichiers de la carte">
            {setup.checks.map((c) => (
              <li key={c.id} className="stack" style={{ gap: 2 }} data-check={c.id} data-state={c.state}>
                <div className="row" style={{ flexWrap: "wrap" }}>
                  <b>{c.label}</b>
                  <StatusDot status={DOT[c.state]} label={STATE_LABELS[c.state]} />
                </div>
                <span>{c.found}</span>
                {c.fix && <span className="tiny soft">À faire : {c.fix}</span>}
              </li>
            ))}
          </ul>
          {setup.modified && (
            <p className="tiny soft" style={{ margin: "8px 0 0" }}>
              Fond posé le {formatDay(setup.modified.slice(0, 10))}. Les données d&apos;OpenStreetMap bougent : le refaire une fois par an
              suffit.
            </p>
          )}
          <p style={{ margin: "12px 0 0" }}>
            <Link className="btn" href="/reglages/carte">
              Vérifier à nouveau
            </Link>{" "}
            {setup.ready && (
              <Link className="btn primary" href="/voyages/carte">
                Ouvrir la carte
              </Link>
            )}
          </p>
        </Panel>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel id="dossier" title="1. Le dossier" span={6}>
          <ol className="steps">
            <li>
              Ouvre le Terminal dans le dossier <code className="mono">deploy/</code> de SYLAS (sur le Mac :{" "}
              <code className="mono">cd ~/Sylas/app/deploy</code>).
            </li>
            <li>
              <code className="mono">mkdir -p data/carte</code>
            </li>
            <li>
              Si le dossier vient d&apos;être créé alors que SYLAS tournait déjà : <code className="mono">docker compose up -d web</code>,
              une fois. Ensuite, plus jamais : les fichiers sont lus à chaque demande.
            </li>
          </ol>
        </Panel>
        <Panel id="polices" title="2. Les polices et les icônes" span={6}>
          <ol className="steps">
            <li>
              Sur github.com/protomaps/basemaps-assets : « Code › Download ZIP » (quelques dizaines de Mo). C&apos;est toi qui télécharges.
            </li>
            <li>
              Copie ses dossiers <code className="mono">fonts/</code> et <code className="mono">sprites/</code> tels quels dans{" "}
              <code className="mono">data/carte/</code>. Il doit y avoir <code className="mono">data/carte/fonts/Noto Sans Regular/</code>{" "}
              et <code className="mono">data/carte/sprites/v4/</code>.
            </li>
          </ol>
          <p className="tiny soft">Polices sous licence SIL Open Font License, icônes sous licence MIT.</p>
        </Panel>
        <Panel id="fond" title="3. Le fond de carte" span={12}>
          <ol className="steps">
            <li>
              Sur maps.protomaps.com/builds, copie le lien du fichier le plus récent (de la forme{" "}
              <code className="mono">https://build.protomaps.com/AAAAMMJJ.pmtiles</code>). Le fichier complet fait environ 120 Go : on
              n&apos;en prend qu&apos;un extrait.
            </li>
            <li>
              Dans <code className="mono">deploy/</code>, en remplaçant la date :
              <br />
              <code className="mono">
                docker run --rm -v &quot;$PWD/data/carte:/out&quot; protomaps/go-pmtiles:v1.31.2 extract
                https://build.protomaps.com/AAAAMMJJ.pmtiles /out/monde.pmtiles --maxzoom=8
              </code>
            </li>
            <li>Reviens ici et clique « Vérifier à nouveau » : la page lit l&apos;en-tête du fichier et dit s&apos;il est complet.</li>
          </ol>
          <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Niveau de détail et poids du fond de carte">
            <table className="table">
              <caption className="sr">Niveau de détail et poids du fond de carte</caption>
              <thead>
                <tr>
                  <th scope="col">Option</th>
                  <th scope="col">Ce qu&apos;on voit</th>
                  <th scope="col">Poids indiqué par le pas à pas</th>
                </tr>
              </thead>
              <tbody>
                <tr>
                  <th scope="row">
                    <code className="mono">--maxzoom=8</code>
                  </th>
                  <td>Pays, régions, villes ; au-delà, la carte s&apos;agrandit sans nouveau détail</td>
                  <td>environ 1 Go</td>
                </tr>
                <tr>
                  <th scope="row">
                    <code className="mono">--maxzoom=9</code>
                  </th>
                  <td>Plus de détail dans les villes</td>
                  <td>environ 2 Go (le poids double à chaque niveau)</td>
                </tr>
              </tbody>
            </table>
          </div>
          <p className="tiny soft">
            Données © OpenStreetMap (licence ODbL), mises en forme par Protomaps ; la mention s&apos;affiche sur la carte. Les poids
            viennent du pas à pas docs/runbooks/carte-sur-le-nas.md : la page affichera le poids réel une fois le fichier posé.
          </p>
        </Panel>
      </SettingsStage>
    </div>
  );
}
