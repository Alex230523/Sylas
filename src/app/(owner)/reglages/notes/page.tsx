import Link from "@/components/link";
import { Panel, StatusDot } from "@/components/hud";
import { embeddingsService, publicUrl } from "@/lib/env";
import { embeddingStatus } from "@/domains/notes/semantic";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Réglages · Notes" };

/**
 * Réglages › Notes (lot 7, ADR 0032) : où en est la recherche par le sens
 * (service local d'empreintes du NAS) et comment créer le Raccourci du mémo
 * vocal. Rien à saisir ici : le service se règle dans deploy/.env.
 */
export default async function NotesSettingsPage() {
  await requireOwnerPage();
  const service = embeddingsService();
  const status = service ? await embeddingStatus(getPool(), service.model) : null;
  const memoEndpoint = new URL("/api/capture/note", publicUrl()).href;
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Notes</h1>
        <p className="page-intro">La recherche par le sens tourne sur le NAS : rien de tes notes ne part ailleurs.</p>
      </div>
      <SettingsStage stage="etat">
        <Panel
          id="sens"
          title="Recherche par le sens"
          aside={<StatusDot status={service ? "ok" : "warning"} label={service ? "Branchée" : "À installer"} />}
          span={12}
        >
          {service && status ? (
            <ul className="list" style={{ gap: 6 }}>
              <li className="row">
                <span>Modèle</span>
                <span className="mono tiny">{service.model}</span>
              </li>
              <li className="row">
                <span>Notes indexées</span>
                <span className="mono tiny">
                  {status.embedded} / {status.notes}
                </span>
              </li>
              <li className="row">
                <span>Morceaux de texte</span>
                <span className="mono tiny">{status.chunks}</span>
              </li>
            </ul>
          ) : (
            <p>
              Démarre le profil Docker « notes » sur le NAS (service d&apos;empreintes) : runbook « Recherche par le sens ». La recherche
              par mots marche sans.
            </p>
          )}
          <p className="tiny soft" style={{ marginTop: 12 }}>
            Les notes modifiées sont indexées toutes les deux minutes.
          </p>
        </Panel>
      </SettingsStage>
      <SettingsStage stage="branchements">
        <Panel id="memo" title="Mémo vocal" span={12}>
          <ol className="stack" style={{ gap: 6, paddingLeft: 18 }}>
            <li>
              Crée un jeton de portée « Notes » dans <Link href="/reglages/raccourcis">Réglages › Raccourcis iOS</Link>.
            </li>
            <li>Dans Raccourcis : « Dicter le texte » (français), puis « Obtenir le contenu de l&apos;URL ».</li>
            <li>
              Adresse <code className="mono">{memoEndpoint}</code>, méthode POST, en-tête{" "}
              <code className="mono">Authorization: Bearer &lt;jeton&gt;</code>, corps JSON avec le champ{" "}
              <code className="mono">texte</code>.
            </li>
            <li>Après une réunion : « Dis Siri, mémo pour SYLAS ». Le compte rendu arrive dans la note de la réunion.</li>
          </ol>
        </Panel>
      </SettingsStage>
    </div>
  );
}
