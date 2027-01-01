import { LinkButton } from "@/components/hud";
import Link from "@/components/link";
import { FileResults } from "@/components/search/file-results";
import styles from "@/components/search/file-results.module.css";
import { activePaperlessConnector } from "@/domains/documents/paperless";
import { FILE_KIND_IDS, FILE_KINDS } from "@/domains/search/file-kinds";
import { FILE_PLACES, fileQuery, searchFiles } from "@/domains/search/files";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Fichiers" };

const PLACE: Record<string, string> = { mails: "Mails", documents: "Documents" };
type Params = Partial<Record<"q" | "de" | "depuis" | "jusque" | "projet" | "type" | "ou", string>>;

/**
 * Recherche de fichiers (Communication V7, MSG9, étape 12B) : une recherche et des filtres, pas un dialogue. Les filtres
 * sont dans l'adresse ; sans aucun filtre, les fichiers les plus récents. Rien n'est téléchargé.
 */
export default async function FilesPage({ searchParams }: { searchParams: Promise<Params> }) {
  await requireOwnerPage();
  const params = await searchParams;
  const text = (v: unknown) => (typeof v === "string" ? v.trim().slice(0, 200) : "");
  const pool = getPool();
  const projects = (await listContexts(pool)).filter(isProjectContext);
  // Une adresse abîmée (date impossible, type inconnu) retire ce filtre-là au lieu de casser la page.
  const keep = <K extends keyof typeof fileQuery.shape>(field: K, value: string) =>
    value && fileQuery.shape[field].safeParse(value).success ? value : undefined;
  const filters = {
    q: text(params.q),
    from: text(params.de),
    since: keep("since", text(params.depuis)),
    until: keep("until", text(params.jusque)),
    contextId: projects.find((p) => p.id === params.projet)?.id,
    kind: FILE_KIND_IDS.find((k) => k === params.type),
    place: FILE_PLACES.find((p) => p === params.ou),
  };
  const [result, paperless] = await Promise.all([searchFiles(pool, getKeyring(), filters), activePaperlessConnector(pool)]);
  const filtered = Object.values(filters).some(Boolean);
  return (
    <div className="stack">
      <div>
        <LinkButton href="/recherche" icon="back">
          Rechercher
        </LinkButton>
        <h1 className="page-title">Fichiers</h1>
        <p className="page-intro">Les pièces jointes de tes mails et de tes messages, et tes documents, au même endroit.</p>
      </div>
      {/* L'adresse porte les filtres : les champs repartent d'elle à chaque recherche. */}
      <form className={`panel ${styles.form}`} role="search" action="/recherche/fichiers" key={JSON.stringify(filters)}>
        <label className={`field ${styles.wide}`}>
          <span>Nom ou texte</span>
          <input
            className="input"
            type="search"
            name="q"
            defaultValue={filters.q}
            maxLength={200}
            placeholder="Nom du fichier, objet, message, résumé…"
          />
        </label>
        <label className="field">
          <span>De</span>
          <input className="input" name="de" defaultValue={filters.from} maxLength={200} placeholder="Une personne, ou « moi »" />
        </label>
        <label className="field">
          <span>Où</span>
          <select className="select" name="ou" defaultValue={filters.place ?? ""}>
            <option value="">Partout</option>
            {FILE_PLACES.map((p) => (
              <option key={p} value={p}>
                {PLACE[p] ?? p}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Type</span>
          <select className="select" name="type" defaultValue={filters.kind ?? ""}>
            <option value="">Tous</option>
            {FILE_KIND_IDS.map((k) => (
              <option key={k} value={k}>
                {FILE_KINDS[k]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Projet</span>
          <select className="select" name="projet" defaultValue={filters.contextId ?? ""}>
            <option value="">Tous</option>
            {projects.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Depuis le</span>
          <input className="input" type="date" name="depuis" defaultValue={filters.since} />
        </label>
        <label className="field">
          <span>Jusqu&apos;au</span>
          <input className="input" type="date" name="jusque" defaultValue={filters.until} />
        </label>
        <div className="cluster">
          <button type="submit" className="btn primary">
            Chercher
          </button>
          {filtered && (
            <Link className="btn" href="/recherche/fichiers">
              Effacer
            </Link>
          )}
        </div>
      </form>
      <FileResults result={result} filtered={filtered} paperlessConnected={Boolean(paperless)} />
    </div>
  );
}
