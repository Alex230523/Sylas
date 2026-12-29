import Link from "@/components/link";
import { formatDayYear } from "@/components/format";
import { Empty, Panel } from "@/components/hud";
import { SkillsEditor } from "@/components/sport/plan-editor";
import { SportSectionView } from "@/components/sport/section-view";
import { calisthenicsAdvice, skillProgress } from "@/domains/sport/calisthenics";
import { listGoals } from "@/domains/sport/goals";
import { parsePeriod } from "@/domains/sport/overview";
import { listSkills } from "@/domains/sport/plan";
import { sectionData } from "@/domains/sport/sections";
import { workoutFacts } from "@/domains/sport/workouts";
import { addDays, localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Sport — calisthénie" };

/**
 * Calisthénie (29/12/2026) : une activité à part, ni une course ni une séance de la rotation. Ses séances, les
 * figures suivies avec leurs étapes, le conseil de la semaine (règles locales, sans IA) et ses objectifs.
 */
export default async function CalisthenicsPage({ searchParams }: { searchParams: Promise<{ periode?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  const period = parsePeriod((await searchParams).periode);
  const [data, skills, facts] = await Promise.all([
    sectionData(pool, "calisthenie", period, today),
    listSkills(pool),
    workoutFacts(pool, { from: addDays(today, -90), to: today }),
  ]);
  const goals = (await listGoals(pool, today)).filter((g) => g.sport === "calisthenics" && g.status === "active");
  const advice = calisthenicsAdvice(
    skills,
    facts.filter((f) => f.sport === "calisthenics").map((f) => f.day),
    today,
  );
  const progress = skills.map((s) => skillProgress(s, today));
  const mastered = progress.reduce((n, p) => n + p.done, 0);
  const total = progress.reduce((n, p) => n + p.total, 0);
  return (
    <SportSectionView
      title="Calisthénie"
      intro="Tes séances de calisthénie, les figures que tu travailles avec leurs étapes, et quoi mettre en avant cette semaine."
      base="/sport/calisthenie"
      overview={data.overview}
      workouts={data.workouts}
      showPlan={false}
    >
      <Panel id="conseil" title="Conseil de la semaine" span={6} aside={<Link href="/sport/planifier?section=calisthenie">Planifier</Link>}>
        <div className="stack">
          <ul className="list" aria-label="Pourquoi ce conseil">
            {advice.reasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
          {advice.work.length > 0 && (
            <>
              <p className="lbl">À travailler, dans cet ordre</p>
              <ol className="list" aria-label="Contenu proposé pour la séance">
                {advice.work.map((w) => (
                  <li key={w.skillId}>
                    <b>{w.name}</b> : {w.step}
                    {w.focus && <span className="chip"> accent de la semaine</span>}
                  </li>
                ))}
              </ol>
            </>
          )}
          <p className="tiny muted">
            Conseil calculé ici, par des règles : il ne lit que tes figures, leurs étapes datées et les jours de tes séances. Travaille une
            figure en début de séance, reposé.
          </p>
        </div>
      </Panel>
      <Panel id="avancement" title="Avancement" span={6} aside={total > 0 ? <b>{`${mastered} / ${total}`}</b> : undefined}>
        {progress.length === 0 ? (
          <Empty>Aucune figure suivie. Ajoute-les dessous, avec leurs étapes de la plus facile à la plus dure.</Empty>
        ) : (
          <ul className="list" aria-label="Avancement par figure">
            {progress.map((p) => (
              <li key={p.id}>
                <div className="row" style={{ gap: 12 }}>
                  <b>{p.name}</b>
                  <span className="tiny muted">
                    {p.done} / {p.total}
                    {p.lastOn ? ` · dernière étape le ${formatDayYear(p.lastOn)}` : ""}
                  </span>
                </div>
                <span
                  className="progress"
                  style={{ display: "flex" }}
                  role="img"
                  aria-label={`${p.name} : ${p.done} étapes sur ${p.total}`}
                >
                  <span className="progress-bar">
                    <span style={{ width: `${p.total ? Math.round((p.done / p.total) * 100) : 0}%` }} />
                  </span>
                </span>
                <span className="tiny muted">{p.complete ? "Toutes les étapes sont franchies." : `Prochaine étape : ${p.next}`}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <Panel id="figures" title="Figures et étapes" span={12} aside={<b>{skills.length}</b>}>
        <SkillsEditor skills={skills} />
      </Panel>
      <Panel id="objectifs" title="Objectifs de calisthénie" span={12} aside={<Link href="/sport/progres">Progrès</Link>}>
        {goals.length === 0 ? (
          <Empty>
            Aucun objectif de calisthénie en cours. Ajoute-en un dans <Link href="/sport/progres">Progrès</Link> (une séance par semaine sur
            l&apos;année, par exemple) : ses étapes servent de jalons.
          </Empty>
        ) : (
          <ul className="list">
            {goals.map((g) => (
              <li key={g.id}>
                <Link href={`/sport/objectifs/${g.id}`}>
                  <b>{g.title}</b>
                </Link>
                <span className="tiny muted">{g.progress ? ` · ${Math.round(g.progress.ratio * 100)} %` : ""}</span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </SportSectionView>
  );
}
