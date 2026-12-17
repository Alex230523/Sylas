import { ContextsEditor } from "@/components/settings/contexts-editor";
import { listContexts } from "@/lib/contexts/contexts";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Contextes" };

export default async function ContextsPage() {
  await requireOwnerPage();
  const contexts = await listContexts(getPool(), { includeArchived: true });
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Contextes</h1>
        <p className="page-intro">
          Chaque élément de SYLAS peut porter un contexte. La couleur sert de pastille (agenda, puces) ; l&apos;identifiant ne change plus
          une fois créé.
        </p>
      </div>
      <section className="panel" aria-label="Liste des contextes">
        <ContextsEditor
          contexts={contexts.map((c) => ({
            id: c.id,
            label: c.label,
            color: c.color,
            archived: c.archived_at !== null,
            parentId: c.parent_id,
          }))}
        />
      </section>
    </div>
  );
}
