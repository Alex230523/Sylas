import Link from "next/link";
import { Empty } from "@/components/hud";
import { MailList } from "@/components/mail/mail-list";
import { ParcelStatus } from "@/components/mail/mail-detail";
import { FicheButton, FicheHost } from "@/components/today/fiche-dialog";
import { formatDay } from "@/components/format";
import { localDate } from "@/lib/time";
import { countMailViews, listMailAccounts, listMails, MAIL_VIEW_LABELS, MAIL_VIEWS, type MailView } from "@/domains/mail/inbox";
import { listOpenParcels } from "@/domains/mail/parcels";
import { listContexts } from "@/lib/contexts/contexts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Mails" };

const EMPTY: Record<MailView, string> = {
  "a-traiter": "Rien n'attend : aucun mail ne demande d'action, de réponse ou n'a d'échéance.",
  boite: "Boîte de réception vide.",
  newsletters: "Aucune newsletter ces 60 derniers jours.",
  factures: "Aucune facture.",
  billets: "Aucun billet ni réservation.",
  commandes: "Aucune commande.",
  envoyes: "Aucun mail envoyé.",
  tout: "Aucun mail.",
};

const STATUS: Record<string, string> = {
  ordered: "Commandé",
  shipped: "Expédié",
  delivered: "Livré",
  returned: "Retourné",
  cancelled: "Annulé",
};

/**
 * Boîte unifiée (Gmail du club, Workspace de Prêt, Outlook perso) : chaque
 * mail arrive classé, résumé et daté par le tri (ADR 0018). Vues du cahier
 * des charges ; recherche dans le texte des mails ; colis suivis.
 */
export default async function MailsPage({
  searchParams,
}: {
  searchParams: Promise<{ vue?: string; compte?: string; q?: string; casquette?: string }>;
}) {
  await requireOwnerPage();
  const params = await searchParams;
  const view: MailView = (MAIL_VIEWS as readonly string[]).includes(params.vue ?? "") ? (params.vue as MailView) : "a-traiter";
  const q = params.q?.trim() || undefined;
  const casquette = params.casquette && /^[a-z0-9]+(-[a-z0-9]+)*$/.test(params.casquette) ? params.casquette : undefined;
  const pool = getPool();
  const today = localDate();
  const accounts = await listMailAccounts(pool);
  const account = accounts.find((a) => a.id === params.compte);
  const [mails, counts, parcels, contexts] = await Promise.all([
    // « ?casquette=tigerstorm » : les mails d'un projet (lien de sa fenêtre).
    listMails(pool, { view: q ? "tout" : view, connectorId: account?.id, contextId: casquette, q, limit: 100 }),
    countMailViews(pool),
    listOpenParcels(pool, today),
    listContexts(pool),
  ]);
  const casquetteLabel = casquette ? (contexts.find((c) => c.id === casquette)?.label ?? casquette) : null;
  const href = (patch: Record<string, string | undefined>) => {
    const next = new URLSearchParams();
    const merged = { vue: view === "a-traiter" ? undefined : view, compte: account?.id, casquette, ...patch };
    for (const [k, v] of Object.entries(merged)) if (v) next.set(k, v);
    const qs = next.toString();
    return qs ? `/mails?${qs}` : "/mails";
  };

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Mails</h1>
          <p className="page-intro">
            Chaque mail arrive classé et résumé par l&apos;IA. Une réponse ne part qu&apos;après ton clic sur « Envoyer ».
          </p>
          {casquetteLabel && (
            <p className="tiny">
              Casquette : <strong>{casquetteLabel}</strong> · <Link href={href({ casquette: undefined })}>Toutes les casquettes</Link>
            </p>
          )}
        </div>
        <div className="cluster">
          <Link className="lnk" href="/reglages/mails">
            Boîtes branchées →
          </Link>
        </div>
      </div>

      {accounts.length === 0 ? (
        <section className="panel">
          <Empty>
            Aucune boîte branchée. <Link href="/reglages/mails">Brancher Gmail, Google Workspace ou Outlook</Link>.
          </Empty>
        </section>
      ) : (
        <>
          <form className="cluster" role="search" action="/mails" style={{ alignItems: "flex-end" }}>
            <label className="field" style={{ flex: "1 1 280px" }}>
              <span>Chercher dans les mails</span>
              <input className="input" type="search" name="q" defaultValue={q ?? ""} placeholder="facture assurance, feuille de match…" />
            </label>
            {account && <input type="hidden" name="compte" value={account.id} />}
            <button type="submit" className="btn">
              Chercher
            </button>
          </form>
          <nav className="tabs" aria-label="Vues des mails">
            {MAIL_VIEWS.map((id) => (
              <Link
                key={id}
                href={href({ vue: id === "a-traiter" ? undefined : id })}
                aria-current={!q && id === view ? "page" : undefined}
              >
                {MAIL_VIEW_LABELS[id]}
                {id === "a-traiter" && counts["a-traiter"] > 0 && <span className="count">{counts["a-traiter"]}</span>}
                {id === "boite" && counts.boite > 0 && <span className="count">{counts.boite}</span>}
              </Link>
            ))}
          </nav>
          {accounts.length > 1 && (
            <nav className="tabs" aria-label="Comptes">
              <Link href={href({ compte: undefined })} aria-current={!account ? "page" : undefined}>
                Tous les comptes
              </Link>
              {accounts.map((a) => (
                <Link key={a.id} href={href({ compte: a.id })} aria-current={account?.id === a.id ? "page" : undefined}>
                  {a.label}
                </Link>
              ))}
            </nav>
          )}
          <section className="panel" aria-labelledby="vue-mails">
            <h2 id="vue-mails" className="lbl">
              <span>{q ? `Recherche « ${q} »` : MAIL_VIEW_LABELS[view]}</span>
              <span>{mails.length}</span>
            </h2>
            <MailList mails={mails} today={today} empty={q ? "Aucun mail ne contient ces mots." : EMPTY[view]} preview />
          </section>
        </>
      )}

      {(view === "commandes" || parcels.length > 0) && (
        <section className="panel" aria-labelledby="colis-titre" id="colis">
          <h2 id="colis-titre" className="lbl">
            <span>Colis suivis</span>
            <span>{parcels.length}</span>
          </h2>
          {parcels.length === 0 ? (
            <Empty>Aucun colis en route ni retournable.</Empty>
          ) : (
            <ul className="list" style={{ gap: 10 }}>
              {parcels.map((p) => (
                <li key={p.itemId} className="row" style={{ alignItems: "center", flexWrap: "wrap" }}>
                  <span>
                    <Link href={`/elements/${p.itemId}`}>{p.title}</Link>
                    <span className="mono tiny muted">
                      {" "}
                      · {STATUS[p.status]}
                      {p.expectedOn && p.status !== "delivered" ? ` · attendu ${formatDay(p.expectedOn)}` : ""}
                      {p.returnUntil && p.status === "delivered" ? ` · retour jusqu'au ${formatDay(p.returnUntil)}` : ""}
                    </span>
                    {p.trackingUrl && (
                      <>
                        {" "}
                        <a className="tiny" href={p.trackingUrl} target="_blank" rel="noopener noreferrer">
                          Suivi
                        </a>
                      </>
                    )}
                  </span>
                  <span className="cluster">
                    {/* La fenêtre du colis (plan unique 21) : contenu, suivi, retour, « Marquer reçu ». */}
                    <FicheButton fiche={`colis:${p.itemId}`} className="btn small" label={`Fenêtre du colis : ${p.title}`}>
                      Fenêtre
                    </FicheButton>
                    <ParcelStatus id={p.itemId} status={p.status} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </section>
      )}
      <FicheHost kinds={["colis", "echeance", "mail", "tache", "projet"]} />
    </div>
  );
}
