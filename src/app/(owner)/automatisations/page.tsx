import Link from "@/components/link";
import { LegalReviewButton } from "@/components/automations/legal-review";
import { CustomRuleForm, RuleControls, ScheduleEditor } from "@/components/automations/rule-controls";
import { Empty } from "@/components/hud";
import { formatAgo, formatDateTime, formatDayLong } from "@/components/format";
import { listContexts } from "@/lib/contexts/contexts";
import { listModules } from "@/lib/modules/settings";
import { localDate } from "@/lib/time";
import { purposeLabel } from "@/ai/models";
import { OTHER_AUTOMATIONS } from "@/automations/catalog";
import { ruleSentence } from "@/automations/engine";
import { describeSchedule } from "@/automations/schedule";
import { listRuleRuns, listRules, type AutomationRun } from "@/automations/store";
import { lastLegalReview } from "@/domains/tasks/legal-review";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Automatisations" };

const STATUS: Record<AutomationRun["status"], string> = { ok: "Fait", skipped: "Rien à faire", error: "Échec" };
const TRIGGER: Record<AutomationRun["trigger"], string> = {
  event: "événement",
  schedule: "horaire",
  manual: "à la demande",
  test: "essai",
};

/**
 * Centre d'automatisations (ADR 0020) : toutes les règles « quand… alors… »
 * de SYLAS et d'Alex, avec leur interrupteur, leur horaire, leur journal
 * d'exécution, « Tester » (à blanc) et « Lancer maintenant ».
 */
export default async function AutomationsPage() {
  await requireOwnerPage();
  const pool = getPool();
  // Veille légale (ADR 0084) : l'année en cours à Bruxelles, et son dernier contrôle noté.
  const legalYear = Number(localDate().slice(0, 4));
  const [rules, runs, contexts, modules, legalReview] = await Promise.all([
    listRules(pool),
    listRuleRuns(pool, { limit: 200 }),
    listContexts(pool),
    listModules(pool),
    lastLegalReview(pool, legalYear),
  ]);
  const moduleOn = new Map(modules.map((m) => [m.id, m.enabled]));
  const moduleLabel = new Map(modules.map((m) => [m.id, m.label]));
  const contextLabel = new Map(contexts.map((c) => [c.id, c.label]));
  const builtin = rules.filter((r) => r.builtin);
  const custom = rules.filter((r) => !r.builtin);
  const engineOn = moduleOn.get("automatisations") ?? false;

  const card = (rule: (typeof rules)[number]) => {
    const missing = (rule.catalog?.modules ?? []).filter((m) => !moduleOn.get(m));
    const ruleRuns = runs.filter((r) => r.ruleId === rule.id).slice(0, 8);
    return (
      <article key={rule.id} id={rule.id} className="panel rule" aria-labelledby={`regle-${rule.id}`}>
        <h3 id={`regle-${rule.id}`} className="lbl">
          <span>{rule.name}</span>
          <span>
            {rule.lastStatus ? `${STATUS[rule.lastStatus]} ${formatAgo(rule.lastRunAt)}` : "jamais passée"}
            {rule.catalog ? ` · lot ${rule.catalog.lot}` : " · règle à toi"}
          </span>
        </h3>
        <p>{ruleSentence(rule, (id) => contextLabel.get(id) ?? id)}</p>
        <p className="tiny muted">
          {rule.schedule &&
            `Horaire : ${describeSchedule(rule.schedule)}${rule.enabled && rule.nextRunAt ? ` (prochain passage ${formatDateTime(rule.nextRunAt)})` : ""}. `}
          {rule.catalog?.events?.length ? "Réagit aux événements du journal. " : ""}
          {rule.catalog?.ai && `Utilise Claude (${purposeLabel(rule.catalog.ai)}). `}
          {missing.length > 0 && `En pause : module ${missing.map((m) => moduleLabel.get(m) ?? m).join(", ")} coupé. `}
        </p>
        {rule.catalog?.outbound && <p className="tiny warn">Agit hors de SYLAS : {rule.catalog.outbound}</p>}
        {rule.id === "veille-legale-manquante" &&
          (legalReview ? (
            <p>
              Contrôle de {legalYear} noté le {formatDayLong(legalReview.reviewedOn)}
              {legalReview.proposals > 0
                ? ` : ${legalReview.proposals} modification${legalReview.proposals > 1 ? "s" : ""} proposée${legalReview.proposals > 1 ? "s" : ""}`
                : ""}
              {legalReview.pending > 0
                ? ` · ${legalReview.pending} repère${legalReview.pending > 1 ? "s" : ""} pas encore publié${legalReview.pending > 1 ? "s" : ""}`
                : ""}
              .
            </p>
          ) : (
            <>
              <p>Aucun contrôle noté pour {legalYear}.</p>
              <LegalReviewButton year={legalYear} />
            </>
          ))}
        <RuleControls id={rule.id} name={rule.name} enabled={rule.enabled} runnable={Boolean(rule.schedule)} custom={!rule.builtin} />
        {rule.schedule && rule.catalog?.schedule && (
          <details>
            <summary className="btn small">Changer l&apos;horaire</summary>
            <ScheduleEditor id={rule.id} schedule={rule.schedule} custom={Boolean(rule.customSchedule)} />
          </details>
        )}
        <details>
          <summary className="btn small">Journal ({ruleRuns.length})</summary>
          {ruleRuns.length === 0 ? (
            <Empty>Aucun passage enregistré.</Empty>
          ) : (
            <ul className="log">
              {ruleRuns.map((run) => (
                <li key={run.id}>
                  <span className="mono tiny muted">{formatDateTime(run.startedAt)}</span>{" "}
                  <span className="mono tiny" data-tone={run.status === "error" ? "critical" : undefined}>
                    {STATUS[run.status]}
                  </span>{" "}
                  <span className="tiny muted">({TRIGGER[run.trigger]})</span> {run.summary ?? ""}
                  {run.error && <span className="tiny warn"> — {run.error}</span>}
                  {run.itemIds.length > 0 && !run.dryRun && (
                    <>
                      {" "}
                      {run.itemIds.slice(0, 3).map((itemId, i) => (
                        <Link key={itemId} className="tiny" href={`/elements/${itemId}`}>
                          {i === 0 ? "voir" : `· ${i + 1}`}
                        </Link>
                      ))}
                    </>
                  )}
                </li>
              ))}
            </ul>
          )}
        </details>
      </article>
    );
  };

  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Automatisations</h1>
        <p className="page-intro">
          Chaque automatisation est une règle visible : coupe-la, change son horaire, essaie-la à blanc, relis ce qu&apos;elle a fait.
          Aucune n&apos;envoie de mail ni n&apos;écrit dans une application sans ta validation.
        </p>
      </div>
      {!engineOn && (
        <p className="alert" data-tone="warning">
          Le module « Centre d&apos;automatisations » est coupé : aucune règle ne tourne.{" "}
          <Link href="/reglages/modules">Réglages › Modules</Link>.
        </p>
      )}
      <section aria-labelledby="fournies" className="stack">
        <h2 id="fournies" className="lbl">
          <span>Règles de SYLAS</span>
          <span>
            {builtin.filter((r) => r.enabled).length} allumée(s) sur {builtin.length}
          </span>
        </h2>
        {builtin.length === 0 ? (
          // Le catalogue est installé par le worker à son démarrage (src/automations/engine.ts, startAutomations).
          <section className="panel">
            <Empty>Les règles de SYLAS s&apos;installent au démarrage du worker, quelques secondes après une mise à jour.</Empty>
          </section>
        ) : (
          builtin.map(card)
        )}
      </section>
      <section aria-labelledby="miennes" className="stack">
        <h2 id="miennes" className="lbl">
          <span>Mes règles</span>
          <span>{custom.length}</span>
        </h2>
        {custom.map(card)}
        <section className="panel" aria-labelledby="nouvelle-regle">
          <h3 id="nouvelle-regle" className="lbl">
            <span>Nouvelle règle « quand… alors… »</span>
          </h3>
          <CustomRuleForm contexts={contexts.filter((c) => !c.archived_at).map((c) => ({ id: c.id, label: c.label }))} />
        </section>
      </section>
      <section className="panel" aria-labelledby="ailleurs">
        <h2 id="ailleurs" className="lbl">
          <span>Automatisations réglées ailleurs</span>
        </h2>
        <ul className="list inline-links" style={{ gap: 8 }}>
          {OTHER_AUTOMATIONS.map((a) => (
            <li key={a.name}>
              <Link href={a.href}>{a.name}</Link> <span className="tiny soft">— {a.description}</span>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
