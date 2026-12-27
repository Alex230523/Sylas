import Link from "@/components/link";
import { Empty, Panel } from "@/components/hud";
import { exploreSkills, type SkillFilter } from "@/domains/crm/skills";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Compétences" };
export const dynamic = "force-dynamic";

const PARAMS = { q: "q", domain: "domaine", language: "langue", city: "ville", project: "projet", organization: "organisation" } as const;

/** Communication V7, étape 09D (C11) : qui sait faire quoi dans le carnet, avec le motif de chaque résultat. Aucun classement. */
export default async function SkillsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireOwnerPage();
  const params = await searchParams;
  const filter = Object.fromEntries(
    Object.entries(PARAMS).map(([key, name]) => [key, typeof params[name] === "string" ? params[name] : ""]),
  ) as SkillFilter;
  const view = await exploreSkills(getPool(), filter);
  const searching = Object.values(filter).some(Boolean);
  const select = (key: keyof typeof PARAMS, label: string, options: { id: string; label: string }[]) => (
    <label className="field">
      <span>{label}</span>
      <select className="select" name={PARAMS[key]} defaultValue={filter[key]}>
        <option value="">Peu importe</option>
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
  const plain = (values: string[]) => values.map((v) => ({ id: v, label: v }));

  return (
    <div className="stack">
      <div>
        <p className="mono tiny muted">
          <Link href="/contacts">Contacts</Link> / compétences
        </p>
        <h1 className="page-title">Compétences</h1>
        <p className="page-intro">
          Qui peut t&apos;aider, et pourquoi. SYLAS connaît les compétences que tu as notées, jamais la disponibilité des gens.
        </p>
      </div>
      <Panel id="chercher-competence" title="Explorer ton réseau" span={12}>
        <form
          key={JSON.stringify(filter)}
          className="stack"
          role="search"
          aria-label="Chercher une compétence"
          action="/contacts/competences"
        >
          <div className="form-grid">
            <label className="field">
              <span>Compétence cherchée</span>
              <input className="input" name="q" defaultValue={filter.q} maxLength={100} placeholder="Fundraising" />
            </label>
            {select("domain", "Domaine", plain(view.options.domains))}
            {select("language", "Langue", plain(view.options.languages))}
            {select("city", "Ville", plain(view.options.cities))}
            {select("project", "Projet", view.options.projects)}
            {select("organization", "Organisation", plain(view.options.organizations))}
          </div>
          <div className="cluster">
            <button type="submit" className="btn small primary">
              Chercher
            </button>
            {searching && <Link href="/contacts/competences">Tout effacer</Link>}
          </div>
        </form>
      </Panel>

      <Panel id="resultats-competences" title={searching ? "Résultats" : "Personnes"} aside={<b>{view.hits.length}</b>} span={12}>
        <p className="tiny muted" style={{ marginBottom: 8 }}>
          {view.filled === 0
            ? "Aucune fiche n'a encore de compétence : ajoute-les depuis une fiche, onglet Organisations."
            : `${view.filled} ${view.filled > 1 ? "fiches ont" : "fiche a"} au moins une compétence ; les autres ne sont pas forcément sans compétence. Ordre alphabétique.`}
        </p>
        {view.hits.length === 0 ? (
          <Empty>{searching ? "Personne de connu avec ces critères." : "Rien à montrer pour l'instant."}</Empty>
        ) : (
          <ul className="list" style={{ gap: 14 }}>
            {view.hits.map((h) => (
              <li key={h.id} className="stack" style={{ gap: 4 }}>
                <h3 style={{ margin: 0, fontSize: "1rem" }}>
                  <Link href={`/contacts/${h.id}`}>{h.name}</Link>
                </h3>
                {h.skills.map((s) => (
                  <p key={s.id} style={{ margin: 0 }}>
                    {s.label}
                    <span className="tiny muted">
                      {" "}
                      · {s.confirmedOn ? `confirmée le ${s.confirmedOn}` : "renseignée, pas confirmée"}
                      {s.domain && ` · ${s.domain}`}
                      {s.context && ` · ${s.context}`}
                    </span>
                  </p>
                ))}
                {h.jobHint && (
                  <p style={{ margin: 0 }}>
                    Indice seulement : sa fonction, « {h.jobHint} »<span className="tiny muted"> · aucune compétence notée</span>
                  </p>
                )}
                <p className="tiny muted" style={{ margin: 0 }}>
                  {[
                    h.jobHint ? null : h.jobTitle,
                    h.organizations.join(", "),
                    h.projects.length ? `projet : ${h.projects.join(", ")}` : null,
                    h.city,
                    h.languages.length ? `parle ${h.languages.join(", ")}` : null,
                    h.lastExchange ? `dernier échange connu : ${h.lastExchange}` : "aucun échange connu",
                    h.lastMet ? `dernière rencontre : ${h.lastMet}` : null,
                    "disponibilité inconnue",
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      {view.groups.length > 0 && (
        <Panel id="toutes-competences" title="Toutes les compétences notées" aside={<b>{view.groups.length}</b>} span={12}>
          <ul className="list" style={{ gap: 6 }}>
            {view.groups.map((g) => (
              <li key={g.key} className="row">
                <span>
                  <Link href={`/contacts/competences?q=${encodeURIComponent(g.label)}`}>{g.label}</Link>
                  {(g.terms.length > 1 || g.terms[0] !== g.label) && <span className="tiny muted"> · écrit : {g.terms.join(", ")}</span>}
                </span>
                <span className="tiny muted">
                  {g.people} personne{g.people > 1 ? "s" : ""}
                </span>
              </li>
            ))}
          </ul>
        </Panel>
      )}
    </div>
  );
}
