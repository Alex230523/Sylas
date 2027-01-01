import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { formatDay } from "@/components/format";
import { GenomeUploadForm, MarkerForm } from "@/components/health/dossier-forms";
import { DeleteRecordButton } from "@/components/health/forms";
import { HealthLocked } from "@/components/health/lock";
import { audit } from "@/lib/audit/audit";
import { isRecentAuth } from "@/lib/auth/owner";
import { getGenome, listGenomeMarkers } from "@/domains/health/dossier";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Génome" };

/**
 * Génome (base, décembre 2026) : le fichier brut d'un test génétique grand
 * public, réduit à « rsid génotype » et chiffré, et les marqueurs qu'Alex
 * suit. SYLAS n'interprète rien et n'envoie rien chez Claude : il range et
 * retrouve. Zone protégée comme toute la Santé.
 */
export default async function GenomePage() {
  const session = await requireOwnerPage();
  if (!isRecentAuth(session.sessionCreatedAt)) return <HealthLocked title="Génome" what="le génome" />;
  const pool = getPool();
  const keyring = getKeyring();
  await audit(pool, { actor: "owner", action: "health.record_viewed", target: "sante", details: { page: "genome" } });
  const [genome, markers] = await Promise.all([getGenome(pool, keyring), listGenomeMarkers(pool, keyring)]);

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Génome</h1>
          <p className="page-intro">
            Les données brutes d&apos;un test génétique (23andMe, AncestryDNA, MyHeritage…), rangées chiffrées, et les marqueurs que tu
            suis. SYLAS n&apos;interprète rien : pour un sens médical, demande à un médecin ou à un conseiller en génétique.
          </p>
        </div>
        <AddMenu
          entries={[
            {
              id: "fichier",
              label: genome ? "Remplacer le fichier brut" : "Le fichier brut",
              title: genome ? "Remplacer le fichier brut" : "Envoyer le fichier brut",
              content: <GenomeUploadForm hasGenome={Boolean(genome)} />,
            },
            { id: "marqueur", label: "Un marqueur à suivre", title: "Ajouter un marqueur", content: <MarkerForm /> },
          ]}
        />
      </div>
      <div className="g">
        <Panel id="fichier" title="Fichier brut" span={6}>
          {genome ? (
            <dl className="facts">
              <dt>Fournisseur</dt>
              <dd>{genome.providerLabel}</dd>
              <dt>Test du</dt>
              <dd>{genome.testedOn ? formatDay(genome.testedOn) : "—"}</dd>
              <dt>Variants lus</dt>
              <dd className="mono">{new Intl.NumberFormat("fr-BE").format(genome.snpCount)}</dd>
              <dt>Envoyé le</dt>
              <dd>{formatDay(genome.uploadedAt.toISOString().slice(0, 10))}</dd>
            </dl>
          ) : (
            <Empty>Aucun fichier. Télécharge tes données brutes chez ton fournisseur, puis envoie-les avec le bouton « Ajouter ».</Empty>
          )}
          {genome && (
            <div style={{ marginTop: 12 }}>
              <DeleteRecordButton url="/api/medical/genome" label="le fichier génétique" />
            </div>
          )}
        </Panel>

        <Panel id="marqueurs" title="Marqueurs suivis" aside={<b>{markers.length}</b>} span={6}>
          {markers.length === 0 ? (
            <Empty>Aucun marqueur suivi : ajoute un identifiant (rs…) pour retrouver ton génotype.</Empty>
          ) : (
            <div className="table-wrap">
              <table className="table">
                <caption className="sr">Marqueurs suivis et génotype lu dans le fichier</caption>
                <thead>
                  <tr>
                    <th scope="col">Marqueur</th>
                    <th scope="col">Génotype</th>
                    <th scope="col">Note</th>
                    <th scope="col">
                      <span className="sr">Retirer</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {markers.map((m) => (
                    <tr key={m.id}>
                      <td>
                        <span className="mono">{m.rsid}</span>
                        {m.label && <span className="tiny soft"> · {m.label}</span>}
                      </td>
                      <td className="mono">{m.genotype ?? (genome ? "absent du fichier" : "—")}</td>
                      <td className="tiny soft" style={{ whiteSpace: "pre-wrap" }}>
                        {m.note ?? ""}
                      </td>
                      <td>
                        <DeleteRecordButton url={`/api/medical/genome/markers/${m.id}`} label={`le marqueur ${m.rsid}`} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
