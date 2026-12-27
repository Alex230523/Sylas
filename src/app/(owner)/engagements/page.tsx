import Link from "@/components/link";
import { ProgramChanges } from "@/components/engagements/changes";
import { Commitments } from "@/components/engagements/commitments";
import { Panel } from "@/components/hud";
import { listChanges } from "@/domains/engagements/changes";
import { listCommitments } from "@/domains/engagements/commitments";
import { listContexts } from "@/lib/contexts/contexts";
import { isProjectContext } from "@/lib/contexts/projects";
import { getKeyring, getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Promesses et changements" };

/**
 * Promesses et changements de programme (Communication V7, MSG9, étape 12C) : ce que SYLAS repère dans les Mails et les
 * Messages. Rien n'est enregistré, ni changé à l'agenda, sans une réponse d'Alex.
 */
export default async function EngagementsPage() {
  await requireOwnerPage();
  const pool = getPool();
  const keys = getKeyring();
  const [board, changes, contexts] = await Promise.all([listCommitments(pool, keys), listChanges(pool, keys), listContexts(pool)]);
  const projects = contexts.filter(isProjectContext).map((c) => ({ id: c.id, label: c.label }));
  return (
    <div className="stack">
      <div>
        <Link className="lnk" href="/messages">
          ← Messages
        </Link>
        <h1 className="page-title">Promesses et changements</h1>
        <p className="page-intro">Ce que tes mails et tes messages annoncent. Rien ne s&apos;enregistre sans toi.</p>
      </div>
      {changes.length > 0 && (
        <Panel id="changements" title="Changements de programme" aside={changes.length}>
          <ProgramChanges items={changes} />
        </Panel>
      )}
      <Panel id="promis" title="Ce que j'ai promis" aside={board.mine.length || undefined}>
        <Commitments items={board.mine} projects={projects} empty="Aucune promesse repérée." />
      </Panel>
      <Panel id="attendu" title="Ce qu'on m'a promis" aside={board.theirs.length || undefined}>
        <Commitments items={board.theirs} projects={projects} empty="Rien d'attendu." />
      </Panel>
      {board.done.length > 0 && (
        <Panel id="tenues" title="Tenues" aside={board.done.length}>
          <Commitments items={board.done} projects={projects} />
        </Panel>
      )}
      <p className="tiny muted">
        Lu par des règles, sans IA, sur 45 jours : une promesse peut manquer. Jamais lus : les conversations privées ou exclues, les
        indésirables et la corbeille.{board.partial && " Beaucoup de messages : seuls les plus récents ont été lus."}
      </p>
    </div>
  );
}
