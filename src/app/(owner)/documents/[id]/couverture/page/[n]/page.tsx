import Link from "next/link";
import { notFound } from "next/navigation";
import { ReconfirmIdentity } from "@/components/auth/reconfirm";
import { isRecentAuth } from "@/lib/auth/owner";
import { AppError } from "@/lib/errors";
import { coveragePageText, getCoverage } from "@/domains/documents/coverage";
import { FIELD_NAMES, type Citation } from "@/domains/documents/coverage-extract";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Page du contrat" };

/**
 * Une page du contrat telle que SYLAS l'a lue, extraits surlignés (plan
 * unique 37) : pour relire une valeur dans son contexte. Zone protégée ;
 * chaque ouverture est notée au journal d'audit, comme celle du fichier.
 */
export default async function CoveragePageText({ params }: { params: Promise<{ id: string; n: string }> }) {
  const session = await requireOwnerPage();
  const { id, n } = await params;
  const page = Number(n);
  if (!isRecentAuth(session.sessionCreatedAt)) {
    return (
      <div className="stack">
        <h1 className="page-title">Page du contrat</h1>
        <section className="panel" aria-labelledby="zone-protegee">
          <h2 id="zone-protegee" className="lbl">
            <span>Reconfirmer ton identité</span>
          </h2>
          <ReconfirmIdentity />
        </section>
      </div>
    );
  }
  const pool = getPool();
  const keyring = getKeyring();
  const coverage = await getCoverage(pool, keyring, id);
  if (!coverage || !Number.isInteger(page)) notFound();
  let read: { text: string; pages: number };
  try {
    read = await coveragePageText(pool, keyring, id, page, "owner");
  } catch (error) {
    if (error instanceof AppError) notFound();
    throw error;
  }
  const citations: Citation[] = [];
  for (const name of FIELD_NAMES) {
    const field = coverage.fields[name];
    if ("items" in field) for (const item of field.items) if (item.citation) citations.push(item.citation);
    if ("citations" in field) citations.push(...field.citations, ...field.candidates.map((c) => c.citation));
  }
  const excerpts = new Set(citations.filter((c) => c.page === page).map((c) => c.excerpt));
  const lines = read.text.split("\n");
  const first = lines.findIndex((l) => excerpts.has(l.replace(/\s+/g, " ").trim()));

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href={`/documents/${id}`}>{coverage.title}</Link> / <Link href={`/documents/${id}/couverture`}>Couverture</Link>
        </p>
        <h1 className="page-title">
          Page {page} sur {read.pages}
        </h1>
        <p className="page-intro coverage-note">
          Le texte de la page tel que SYLAS l&apos;a lu ; les lignes reprises dans la fiche sont surlignées.{" "}
          <a href={`/api/documents/${id}/fichier#page=${page}`} target="_blank" rel="noreferrer">
            Ouvrir le PDF à cette page
          </a>
          .
        </p>
      </div>
      <section className="panel" aria-labelledby="t-texte">
        <h2 id="t-texte" className="lbl">
          <span>Texte lu</span>
        </h2>
        {read.text.trim() ? (
          <div className="coverage-page mono">
            {lines.map((line, i) => {
              const hit = excerpts.has(line.replace(/\s+/g, " ").trim());
              return hit ? (
                <mark key={i} id={i === first ? "extrait" : undefined}>
                  {line}
                </mark>
              ) : (
                <span key={i}>{line}</span>
              );
            })}
          </div>
        ) : (
          <p className="tiny soft">Aucun texte sur cette page (un scan ?) : ouvre le PDF pour la lire.</p>
        )}
      </section>
      <nav className="cluster" aria-label="Pages">
        {page > 1 && <Link href={`/documents/${id}/couverture/page/${page - 1}`}>← Page {page - 1}</Link>}
        {page < Math.min(read.pages, 60) && <Link href={`/documents/${id}/couverture/page/${page + 1}`}>Page {page + 1} →</Link>}
      </nav>
    </div>
  );
}
