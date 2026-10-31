import { StatusDot } from "@/components/hud";
import { ModuleToggle } from "@/components/settings/module-toggle";
import { isAvailable } from "@/lib/modules/registry";
import { listModules } from "@/lib/modules/settings";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Modules" };

/** Les 20 modules du plan directeur, leur lot, et l'interrupteur des modules livrés. */
export default async function ModulesPage() {
  await requireOwnerPage();
  const modules = await listModules(getPool());
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Modules</h1>
        <p className="page-intro">
          Un lot ne démarre qu&apos;une fois le précédent validé par sa recette. Un module livré peut être coupé sans rien casser ; un
          module à venir n&apos;a pas encore de code. Difficulté : 1 = un week-end, 5 = plusieurs semaines. Urgence : 5 = tous les jours.
        </p>
      </div>
      <section className="panel" aria-label="Modules par lot">
        <div className="table-wrap">
          <table className="table">
            <caption className="sr">Modules de SYLAS</caption>
            <thead>
              <tr>
                <th scope="col">Lot</th>
                <th scope="col">Module</th>
                <th scope="col">Contenu</th>
                <th scope="col" className="num">
                  Diff.
                </th>
                <th scope="col" className="num">
                  Urg.
                </th>
                <th scope="col">État</th>
              </tr>
            </thead>
            <tbody>
              {modules.map((m) => (
                <tr key={m.id}>
                  <td className="mono">{m.lot}</td>
                  <td>{m.label}</td>
                  <td className="soft">{m.summary}</td>
                  <td className="num">{m.difficulty}</td>
                  <td className="num">{m.urgency}</td>
                  <td>
                    {isAvailable(m) && m.toggleable ? (
                      <ModuleToggle id={m.id} label={m.label} enabled={m.enabled} />
                    ) : (
                      <StatusDot
                        status={m.status === "à venir" ? "unknown" : m.status === "en recette" ? "warning" : "ok"}
                        label={m.status.toUpperCase()}
                      />
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
