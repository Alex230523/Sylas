import Link from "next/link";
import { Empty, Panel } from "@/components/hud";
import { NewNote } from "@/components/notes/note-forms";
import { NotesTabs } from "@/components/notes/tabs";
import { BUILTIN_TEMPLATES, BUILTIN_TEMPLATE_IDS } from "@/domains/notes/format";
import { listNotes } from "@/domains/notes/notes";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Modèles de notes" };

/** Modèles de notes (lot 7) : ceux de SYLAS (Réunion, Lecture, Projet, Idée) et les tiens. */
export default async function NoteTemplatesPage() {
  await requireOwnerPage();
  const templates = await listNotes(getPool(), { templates: true });
  return (
    <div className="stack">
      <div>
        <h1 className="page-title">Modèles</h1>
        <p className="page-intro">
          Le point de départ d&apos;une nouvelle note. Une note de réunion créée depuis l&apos;agenda part du modèle « Réunion ».
        </p>
      </div>
      <NotesTabs current="/notes/modeles" />
      <div className="g">
        <Panel id="sylas" title="Modèles de SYLAS" span={6}>
          <ul className="list" style={{ gap: 6 }}>
            {BUILTIN_TEMPLATE_IDS.map((id) => (
              <li key={id} className="row">
                <span>{BUILTIN_TEMPLATES[id].title}</span>
                <span className="mono tiny">{BUILTIN_TEMPLATES[id].category.toUpperCase()}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Panel id="miens" title="Mes modèles" aside={<b>{templates.length}</b>} span={6}>
          <div className="stack">
            <NewNote templates={[]} isTemplate />
            {templates.length === 0 ? (
              <Empty>Aucun modèle à toi : crée-en un, ou fais d&apos;une note un modèle depuis sa page.</Empty>
            ) : (
              <ul className="list" style={{ gap: 6 }}>
                {templates.map((t) => (
                  <li key={t.id}>
                    <Link href={`/notes/${t.id}`}>{t.title}</Link>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </Panel>
      </div>
    </div>
  );
}
