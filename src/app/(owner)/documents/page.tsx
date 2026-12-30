import Link from "@/components/link";
import { formatAgo, formatDay } from "@/components/format";
import { ContextChip, Empty, Panel } from "@/components/hud";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { RetryImportButton, VaultUploadForm } from "@/components/documents/document-forms";
import { isRecentAuth } from "@/lib/auth/owner";
import { listContexts } from "@/lib/contexts/contexts";
import { localDate } from "@/lib/time";
import { countExpiringDocuments, listDocuments, listFolders, PAGE_SIZE } from "@/domains/documents/documents";
import { CATEGORIES, CATEGORY_IDS, expiryLabel, expiryState, formatSize, type Category } from "@/domains/documents/format";
import { listImports, type ImportStatus } from "@/domains/documents/imports";
import { PAPERLESS_CONNECTOR_ID } from "@/connectors/documents-accounts";
import { getConnector } from "@/connectors/store";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Documents" };

const STATUS: Record<ImportStatus, string> = {
  pending: "téléchargement…",
  ready: "à ranger…",
  sent: "Paperless le traite…",
  done: "rangé",
  failed: "échec",
};

type Search = { q?: string; categorie?: string; rangement?: string; expire?: string; contexte?: string; dossier?: string; page?: string };

function hrefWith(current: Search, change: Partial<Search>): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries({ ...current, ...change })) if (value) params.set(key, value);
  const query = params.toString();
  return query ? `/documents?${query}` : "/documents";
}

/**
 * Documents (ADR 0025) : tous les documents, quel que soit leur rangement
 * (coffre chiffré de SYLAS, ou Paperless), leurs expirations, et ce qui est
 * en cours de rangement. Le contenu du coffre (fichiers, titres de santé)
 * ne s'ouvre qu'après une confirmation récente.
 */
export default async function DocumentsPage({ searchParams }: { searchParams: Promise<Search> }) {
  const session = await requireOwnerPage();
  const search = await searchParams;
  const recent = isRecentAuth(session.sessionCreatedAt);
  const pool = getPool();
  const keyring = getKeyring();
  const today = localDate();
  const category = CATEGORY_IDS.find((c) => c === search.categorie);
  const storage = search.rangement === "coffre" ? "vault" : search.rangement === "paperless" ? "paperless" : undefined;
  const page = Math.max(1, Math.min(1000, Number(search.page) || 1));
  const [{ documents, total }, imports, contexts, paperless, expiring, folders] = await Promise.all([
    listDocuments(
      pool,
      {
        q: search.q || undefined,
        category,
        storage,
        expiring: search.expire === "1",
        // « - » : sans projet, sans sous-dossier (ce qui reste à ranger).
        contextId: search.contexte || undefined,
        folder: search.dossier || undefined,
        page,
      },
      recent ? keyring : null,
      today,
    ),
    listImports(pool, keyring, { revealSensitive: recent }),
    listContexts(pool),
    getConnector(pool, PAPERLESS_CONNECTOR_ID),
    countExpiringDocuments(pool, today),
    listFolders(pool),
  ]);
  // L'arborescence : un projet, ses sous-dossiers. « Sans projet » en dernier.
  const tree = [...new Set(folders.map((f) => f.contextId))].map((contextId) => {
    const rows = folders.filter((f) => f.contextId === contextId);
    return {
      contextId,
      label: rows[0]!.contextLabel ?? "Sans projet",
      count: rows.reduce((sum, f) => sum + f.count, 0),
      folders: rows,
    };
  });
  const hasFolders = folders.some((f) => f.folder !== null) || tree.length > 1;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const paperlessUrl = typeof paperless?.config.publicUrl === "string" ? paperless.config.publicUrl : null;

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Documents</h1>
          <p className="page-intro">
            Papiers d&apos;identité et documents de santé dans le coffre chiffré de SYLAS ; factures, contrats et garanties dans Paperless
            {paperless ? "" : " (pas encore branché)"}. Les dates d&apos;expiration donnent une tâche « Renouveler » le moment venu.
          </p>
        </div>
        <div className="cluster">
          {paperlessUrl && (
            <a className="lnk" href={paperlessUrl} target="_blank" rel="noreferrer">
              Ouvrir Paperless →
            </a>
          )}
          <Link className="lnk" href="/reglages/documents">
            Réglages →
          </Link>
        </div>
      </div>

      {(expiring.expired > 0 || expiring.soon > 0) && search.expire !== "1" && (
        <p className="alert" data-tone={expiring.expired ? "critical" : undefined}>
          {expiring.expired > 0 &&
            `${expiring.expired} document${expiring.expired > 1 ? "s" : ""} expiré${expiring.expired > 1 ? "s" : ""}. `}
          {expiring.soon > 0 && `${expiring.soon} à renouveler bientôt. `}
          <Link href={hrefWith({}, { expire: "1" })}>Voir lesquels</Link>
        </p>
      )}

      <form
        // Remonté à chaque changement de filtre : un lien de l'arborescence doit se voir dans les menus déroulants.
        key={JSON.stringify(search)}
        className="cluster"
        style={{ alignItems: "flex-end" }}
        role="search"
        aria-label="Filtrer les documents"
      >
        <label className="field" style={{ flex: "1 1 220px" }}>
          <span>Rechercher</span>
          <input className="input" type="search" name="q" defaultValue={search.q ?? ""} placeholder="Titre, correspondant, étiquette" />
        </label>
        <label className="field">
          <span>Catégorie</span>
          <select className="select" name="categorie" defaultValue={category ?? ""}>
            <option value="">Toutes</option>
            {CATEGORY_IDS.map((c) => (
              <option key={c} value={c}>
                {CATEGORIES[c]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Rangement</span>
          <select className="select" name="rangement" defaultValue={search.rangement ?? ""}>
            <option value="">Partout</option>
            <option value="coffre">Coffre chiffré</option>
            <option value="paperless">Paperless</option>
          </select>
        </label>
        <label className="field">
          <span>Contexte</span>
          <select className="select" name="contexte" defaultValue={search.contexte ?? ""}>
            <option value="">Tous</option>
            <option value="-">Sans projet</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        {/* Le sous-dossier choisi dans l'arborescence reste choisi quand on affine les filtres. */}
        {search.dossier && <input type="hidden" name="dossier" value={search.dossier} />}
        <label className="toggle">
          <input type="checkbox" name="expire" value="1" defaultChecked={search.expire === "1"} /> À renouveler
        </label>
        <button type="submit" className="btn">
          Filtrer
        </button>
        {Object.values(search).some(Boolean) && (
          <Link className="lnk" href="/documents">
            Tout voir
          </Link>
        )}
      </form>

      {/* 29/12/2026 : les documents par projet, puis par sous-dossier. Un projet se replie. */}
      {hasFolders && (
        <nav className="panel" aria-labelledby="dossiers">
          <h2 id="dossiers" className="lbl">
            <span>Dossiers</span>
          </h2>
          <div className="doc-tree">
            {tree.map((project) => {
              const key = project.contextId ?? "-";
              const current = search.contexte === key;
              return (
                <details key={key} open={current || tree.length <= 4}>
                  <summary>
                    <span>{project.label}</span>
                    <span className="tiny muted">{project.count}</span>
                  </summary>
                  <ul>
                    <li>
                      <Link
                        className="lnk"
                        href={hrefWith({}, { contexte: project.contextId ?? "-" })}
                        aria-current={current && !search.dossier ? "page" : undefined}
                      >
                        Tout le projet
                      </Link>
                    </li>
                    {project.folders.map((f) => (
                      <li key={f.folder ?? "-"}>
                        <Link
                          className="lnk"
                          href={hrefWith({}, { contexte: project.contextId ?? "-", dossier: f.folder ?? "-" })}
                          aria-current={current && search.dossier === (f.folder ?? "-") ? "page" : undefined}
                        >
                          {f.folder ?? "Sans sous-dossier"}
                        </Link>{" "}
                        <span className="tiny muted">{f.count}</span>
                      </li>
                    ))}
                  </ul>
                </details>
              );
            })}
          </div>
        </nav>
      )}

      <section className="panel" aria-labelledby="liste">
        <h2 id="liste" className="lbl">
          <span>{search.expire === "1" ? "À renouveler" : "Documents"}</span>
          <span>{total}</span>
        </h2>
        {documents.length === 0 ? (
          <Empty>{Object.values(search).some(Boolean) ? "Aucun document pour ces filtres." : "Aucun document pour l'instant."}</Empty>
        ) : (
          <div className="table-wrap">
            <table className="table">
              <caption className="sr">Documents</caption>
              <thead>
                <tr>
                  <th scope="col">Document</th>
                  <th scope="col">Catégorie</th>
                  <th scope="col" className="wide-only">
                    Rangement
                  </th>
                  <th scope="col" className="wide-only">
                    Date
                  </th>
                  <th scope="col">Expiration</th>
                </tr>
              </thead>
              <tbody>
                {documents.map((d) => {
                  const state = expiryState(d.expiresOn, d.remindDays, today);
                  return (
                    <tr key={d.id}>
                      <td>
                        <Link href={`/documents/${d.id}`}>{d.title}</Link>
                        {d.correspondent && <span className="tiny muted"> · {d.correspondent}</span>}
                        {d.contextLabel && (
                          <>
                            {" "}
                            <ContextChip label={d.contextLabel} color={d.contextColor} />
                          </>
                        )}
                        {d.folder && <span className="tiny muted"> · {d.folder}</span>}
                      </td>
                      <td>{CATEGORIES[d.category as Category]}</td>
                      <td className="tiny wide-only">
                        {d.storage === "vault" ? "Coffre chiffré" : "Paperless"}
                        {d.sizeBytes ? <span className="muted"> · {formatSize(d.sizeBytes)}</span> : null}
                      </td>
                      <td className="mono tiny wide-only">{d.documentDate ? formatDay(d.documentDate) : "—"}</td>
                      <td className="tiny">
                        {d.expiresOn ? (
                          <span className="due mono" data-tone={state === "expired" ? "late" : state === "soon" ? "today" : undefined}>
                            {expiryLabel(d.expiresOn, today)}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 && (
          <nav className="cluster" aria-label="Pages" style={{ marginTop: 12 }}>
            {page > 1 && (
              <Link className="lnk" href={hrefWith(search, { page: String(page - 1) })}>
                ← Précédents
              </Link>
            )}
            <span className="tiny mono muted">
              Page {page} / {pages}
            </span>
            {page < pages && (
              <Link className="lnk" href={hrefWith(search, { page: String(page + 1) })}>
                Suivants →
              </Link>
            )}
          </nav>
        )}
      </section>

      <div className="g">
        <Panel id="a-ranger" title="À ranger" aside={<b>{imports.filter((i) => i.status !== "done").length}</b>} span={6}>
          {imports.length === 0 ? (
            <Empty>
              Rien en cours. Depuis un mail, « Ranger » une pièce jointe ; depuis l&apos;iPhone, le Raccourci « Range ce ticket ».
            </Empty>
          ) : (
            <ul className="list" style={{ gap: 8 }}>
              {imports.map((i) => (
                <li key={i.id} className="stack" style={{ gap: 4 }}>
                  <div className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                    <span>
                      {i.documentId ? (
                        <Link href={`/documents/${i.documentId}`}>{i.title ?? CATEGORIES[i.category]}</Link>
                      ) : (
                        (i.title ?? CATEGORIES[i.category])
                      )}
                      <span className="tiny muted">
                        {" "}
                        · {i.source === "capture" ? "Raccourci" : "pièce jointe"} → {i.destination === "vault" ? "coffre" : "Paperless"} ·{" "}
                        {formatAgo(i.createdAt.toISOString())}
                      </span>
                    </span>
                    <span className="cluster">
                      <span className="due mono tiny" data-tone={i.status === "failed" ? "late" : undefined}>
                        {STATUS[i.status]}
                      </span>
                      {i.status === "failed" && <RetryImportButton id={i.id} />}
                    </span>
                  </div>
                  {i.status === "failed" && i.lastError && <p className="tiny soft">{i.lastError}</p>}
                  {i.mailItemId && i.status !== "done" && (
                    <Link className="tiny" href={`/mails/${i.mailItemId}`}>
                      Voir le mail
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="coffre" title="Ranger dans le coffre" span={6}>
          {recent ? (
            <VaultUploadForm contexts={contexts.map((c) => ({ id: c.id, label: c.label }))} />
          ) : (
            <div className="stack">
              <p className="tiny soft">
                Le coffre chiffre chaque fichier dans la base de SYLAS (et donc dans chaque sauvegarde). Y déposer ou ouvrir un fichier
                demande une confirmation de moins de 30 minutes.
              </p>
              <ReconfirmIdentity />
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
