import { PrintButton } from "@/components/print-button";
import { localDate } from "@/lib/time";
import { formatCents } from "@/domains/finances/format";
import {
  CYCLES,
  ELEMENT_STATUSES,
  EXPOSURES,
  label,
  monthsLabel,
  PLANT_STATUSES,
  PRIORITIES,
  SPACE_STATUSES,
  TOXICITY,
  ZONES,
} from "@/domains/homestead/format";
import { listPlants } from "@/domains/homestead/plants";
import { listElements, listSpaces, overview } from "@/domains/homestead/spaces";
import { getNote, listNotes } from "@/domains/notes/notes";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Dossier de transmission" };

/**
 * Dossier de transmission (lot 7) : tout le Homestead sur une page à
 * imprimer (ou enregistrer en PDF depuis le navigateur), pour qu'un proche
 * puisse reprendre le projet : espaces et systèmes, éléments choisis, plantes
 * et leurs mois, notes de la catégorie « Homestead ». Pas de montants des
 * comptes bancaires : seulement budgets, coûts et dépenses reliées.
 */
export default async function HandoverPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [spaces, elements, plants, summaries] = await Promise.all([
    listSpaces(pool),
    listElements(pool),
    listPlants(pool),
    listNotes(pool, { category: "Homestead" }),
  ]);
  const notes = (await Promise.all(summaries.slice(0, 50).map((n) => getNote(pool, n.id)))).filter((n) => n !== null);
  const { totals } = overview(spaces);
  const spaceName = new Map(spaces.map((s) => [s.id, s.name]));
  const toxic = plants.filter((p) => p.toxicTo.length);

  return (
    <div className="stack dossier">
      <header>
        <h1 className="page-title">Dossier de transmission du Homestead</h1>
        <p className="tiny muted">Établi le {localDate()} par SYLAS. À garder avec les papiers de la maison.</p>
        <div className="no-print" style={{ marginTop: 8 }}>
          <PrintButton label="Imprimer ou enregistrer en PDF" />
        </div>
      </header>
      <section aria-labelledby="d-resume">
        <h2 id="d-resume">En résumé</h2>
        <p>
          {totals.spaces} espace(s), dont {totals.done} terminé(s). Budget prévu {formatCents(totals.budgetCents)}, éléments estimés à{" "}
          {formatCents(totals.elementsCostCents)}, {formatCents(totals.spentCents)} déjà dépensés.
        </p>
      </section>
      <section aria-labelledby="d-espaces">
        <h2 id="d-espaces">Espaces et systèmes</h2>
        {spaces.length === 0 ? (
          <p>Aucun espace.</p>
        ) : (
          spaces.map((s) => (
            <article key={s.id} className="dossier-block">
              <h3>
                {s.name}{" "}
                <span className="tiny muted">
                  — phase {s.phase}, {label(SPACE_STATUSES, s.status).toLowerCase()}, priorité {label(PRIORITIES, s.priority).toLowerCase()}
                </span>
              </h3>
              <p className="tiny">Zones : {s.zones.map((z) => ZONES[z].label).join(", ") || "aucune"}</p>
              {s.notes && <p>{s.notes}</p>}
              <ul>
                {elements
                  .filter((e) => e.spaceIds.includes(s.id))
                  .map((e) => (
                    <li key={e.id}>
                      {e.name} ({label(ELEMENT_STATUSES, e.status).toLowerCase()}
                      {e.costCents !== null ? `, ${formatCents(e.costCents)}` : ""}){e.url ? ` — ${e.url}` : ""}
                    </li>
                  ))}
              </ul>
            </article>
          ))
        )}
        {elements.some((e) => !e.spaceIds.length) && (
          <p className="tiny">
            Éléments sans espace :{" "}
            {elements
              .filter((e) => !e.spaceIds.length)
              .map((e) => e.name)
              .join(", ")}
            .
          </p>
        )}
      </section>
      <section aria-labelledby="d-plantes">
        <h2 id="d-plantes">Plantes</h2>
        {plants.length === 0 ? (
          <p>Aucune plante.</p>
        ) : (
          <div className="table-wrap" tabIndex={0} role="group" aria-label="Tableau : Plantes">
            <table className="table">
              <thead>
                <tr>
                  <th scope="col">Plante</th>
                  <th scope="col">État</th>
                  <th scope="col">Cycle</th>
                  <th scope="col">Semis</th>
                  <th scope="col">Plantation</th>
                  <th scope="col">Récolte</th>
                  <th scope="col">Exposition</th>
                  <th scope="col">Espace</th>
                </tr>
              </thead>
              <tbody>
                {plants.map((p) => (
                  <tr key={p.id}>
                    <th scope="row">{p.name}</th>
                    <td>{label(PLANT_STATUSES, p.status)}</td>
                    <td>{label(CYCLES, p.cycle)}</td>
                    <td>{monthsLabel(p.sowMonths)}</td>
                    <td>{monthsLabel(p.plantMonths)}</td>
                    <td>{monthsLabel(p.harvestMonths)}</td>
                    <td>{p.exposure.map((e) => label(EXPOSURES, e)).join(", ") || "—"}</td>
                    <td>{p.spaceId ? (spaceName.get(p.spaceId) ?? "—") : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {toxic.length > 0 && (
          <p>
            <strong>Attention, plantes toxiques :</strong>{" "}
            {toxic.map((p) => `${p.name} (pour ${p.toxicTo.map((t) => label(TOXICITY, t).toLowerCase()).join(", ")})`).join(" ; ")}.
          </p>
        )}
      </section>
      <section aria-labelledby="d-notes">
        <h2 id="d-notes">Notes « Homestead »</h2>
        {notes.length === 0 ? (
          <p className="tiny">
            Range des notes dans la catégorie « Homestead » pour qu&apos;elles apparaissent ici (modes d&apos;emploi, fournisseurs,
            contacts…).
          </p>
        ) : (
          notes.map((n) => (
            <article key={n.id} className="dossier-block">
              <h3>{n.title}</h3>
              <p style={{ whiteSpace: "pre-wrap" }}>{n.text}</p>
            </article>
          ))
        )}
      </section>
    </div>
  );
}
