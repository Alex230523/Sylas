import { Panel } from "@/components/hud";
import { CategoriesEditor, DeadlinesEditor, TemplatesEditor } from "@/components/settings/task-settings";
import { listContexts } from "@/lib/contexts/contexts";
import { listCategories } from "@/domains/tasks/categories";
import { DEADLINE_SUGGESTIONS, listDeadlines } from "@/domains/tasks/deadlines";
import { listTemplates } from "@/domains/tasks/templates";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";
import { SettingsStage } from "@/components/settings/stages";

export const metadata = { title: "Tâches — réglages" };

/** Catégories, modèles de préparation et de suivi, échéances récurrentes. */
export default async function TaskSettingsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const [categories, templates, deadlines, contexts] = await Promise.all([
    listCategories(pool, { includeArchived: true }),
    listTemplates(pool),
    listDeadlines(pool),
    listContexts(pool),
  ]);
  const contextOptions = contexts.map((c) => ({ id: c.id, label: c.label }));
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Tâches</h1>
        <p className="page-intro">
          Les modèles créent les tâches de préparation et de suivi des événements de l&apos;agenda (une seule fois par événement) ; les
          échéances récurrentes créent la tâche quelques semaines avant chaque date.
        </p>
      </div>
      <SettingsStage stage="comportement">
        <Panel id="categories" title="Catégories" span={4}>
          <CategoriesEditor categories={categories.map((c) => ({ id: c.id, label: c.label, archived: c.archived }))} />
        </Panel>
        <Panel id="modeles" title="Modèles de préparation et de suivi" span={8}>
          <TemplatesEditor
            contexts={contextOptions}
            templates={templates.map((t) => ({
              id: t.id,
              name: t.name,
              keywords: t.keywords,
              contextId: t.contextId,
              enabled: t.enabled,
              steps: t.steps.map((s) => ({ title: s.title, offsetDays: s.offsetDays, importance: s.importance })),
            }))}
          />
        </Panel>
        <Panel id="echeances" title="Échéances récurrentes" span={12}>
          <DeadlinesEditor
            contexts={contextOptions}
            categories={categories.filter((c) => !c.archived).map((c) => ({ id: c.id, label: c.label }))}
            suggestions={DEADLINE_SUGGESTIONS}
            deadlines={deadlines.map((d) => ({
              id: d.id,
              title: d.title,
              recurrenceLabel: d.recurrenceLabel,
              nextDueOn: d.nextDueOn,
              leadDays: d.leadDays,
              contextLabel: contexts.find((c) => c.id === d.contextId)?.label ?? null,
            }))}
          />
        </Panel>
      </SettingsStage>
    </div>
  );
}
