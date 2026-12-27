import Link from "@/components/link";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { EXPORT_FORMATS, FORMAT_LABELS, previewExport, type ExportFormat } from "@/domains/crm/export";
import { directorySearch, exportQuery, type DirectoryParams } from "@/domains/crm/directory-query";
import { isRecentAuth } from "@/lib/auth/owner";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Exporter des contacts" };

const SCOPES = { selection: "La sélection", filtres: "Les résultats filtrés", tout: "Tout le carnet" } as const;
type Scope = keyof typeof SCOPES;

/**
 * Exporter des contacts (Communication V7, C3) : on voit le format, le nombre de fiches, les colonnes et ce qui
 * est laissé de côté AVANT de produire le fichier. Le fichier ne part chez personne : il est téléchargé ici.
 */
export default async function ExportContactsPage({
  searchParams,
}: {
  searchParams: Promise<DirectoryParams & { format?: string; portee?: string; ids?: string }>;
}) {
  const session = await requireOwnerPage();
  const params = await searchParams;
  const format: ExportFormat = (EXPORT_FORMATS as readonly string[]).includes(String(params.format))
    ? (params.format as ExportFormat)
    : "csv";
  const hasSelection = Boolean(params.ids);
  const scope: Scope = params.portee === "tout" ? "tout" : params.portee === "selection" && hasSelection ? "selection" : "filtres";
  const query = (patch: Record<string, string | undefined>) => {
    const next = directorySearch(params);
    const merged = { format, portee: scope, ids: params.ids as string | undefined, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    return next.toString();
  };
  const preview = await previewExport(getPool(), exportQuery(new URLSearchParams(query({}))));
  const back = directorySearch(params).toString();

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href={back ? `/contacts?${back}` : "/contacts"}>Contacts</Link> / exporter
        </p>
        <h1 className="page-title">Exporter des contacts</h1>
        <p className="page-intro">Le fichier est produit ici et téléchargé sur cet appareil ; rien n&apos;est envoyé à un tiers.</p>
      </div>
      <section className="panel stack" aria-labelledby="t-format">
        <h2 id="t-format" className="lbl">
          <span>Format</span>
        </h2>
        <div className="cluster">
          {EXPORT_FORMATS.map((f) => (
            <Link
              key={f}
              className="chip"
              href={`/contacts/exporter?${query({ format: f })}`}
              aria-current={f === format ? "true" : undefined}
            >
              {FORMAT_LABELS[f]}
            </Link>
          ))}
        </div>
        <h2 className="lbl">
          <span>Quelles fiches</span>
        </h2>
        <div className="cluster">
          {(Object.keys(SCOPES) as Scope[])
            .filter((s) => s !== "selection" || hasSelection)
            .map((s) => (
              <Link
                key={s}
                className="chip"
                href={`/contacts/exporter?${query({ portee: s })}`}
                aria-current={s === scope ? "true" : undefined}
              >
                {SCOPES[s]}
              </Link>
            ))}
        </div>
      </section>
      <section className="panel stack" aria-labelledby="t-apercu">
        <h2 id="t-apercu" className="lbl">
          <span>Aperçu</span>
        </h2>
        <p>
          <b>{preview.count}</b> fiche{preview.count > 1 ? "s" : ""} au format <b>{FORMAT_LABELS[format]}</b>
          {preview.sample.length ? ` (${preview.sample.join(", ")}${preview.count > preview.sample.length ? "…" : ""})` : ""}.
        </p>
        <p className="tiny">Colonnes : {preview.columns.join(", ")}.</p>
        <p className="tiny soft">
          Jamais exportés : {preview.omitted.join(", ")}. Les numéros restent du texte, les accents sont gardés, aucune cellule ne devient
          une formule.
        </p>
        {!isRecentAuth(session.sessionCreatedAt) ? (
          <div className="stack">
            <p className="soft">Exporter le carnet demande une connexion de moins de 30 minutes.</p>
            <ReconfirmIdentity />
          </div>
        ) : preview.count === 0 ? (
          <p className="soft">Rien à exporter avec ces critères.</p>
        ) : (
          <a className="btn primary" href={`/api/contacts/export?${query({})}`} download>
            Télécharger le fichier
          </a>
        )}
      </section>
    </div>
  );
}
