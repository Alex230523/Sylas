import Link from "@/components/link";
import { formatDay } from "@/components/format";
import { AddMenu } from "@/components/add-menu";
import { Empty, Panel } from "@/components/hud";
import { ReadingNow } from "@/components/inventory/reading-now";
import { ObjectiveList } from "@/components/objectives/cards";
import { LearningForm, LearningStageButton } from "@/components/objectives/learning-forms";
import { learningCard } from "@/domains/objectives/learning";
import { LEARNING_KIND_IDS, LEARNING_KINDS, LEARNING_STAGE_IDS, LEARNING_STAGES } from "@/domains/objectives/learning-format";
import { loadObjectives } from "@/domains/objectives/overview";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Objectifs perso" };

/**
 * Objectifs perso : la lecture, comptée d'après la bibliothèque (un livre noté
 * « lu » compte l'année de sa date de fin), et les objectifs de l'année.
 */
export default async function PersonalObjectivesPage() {
  await requireOwnerPage();
  const today = localDate();
  const year = Number(today.slice(0, 4));
  const { cards, reading, life, learning } = await loadObjectives(getPool(), today);
  // Les objectifs de l'année ; les apprentissages ont leur propre bloc.
  const perso = cards.filter((c) => c.area === "perso" && c.origin !== "Apprendre");
  const learningNow = learning.filter((g) => g.stage === "active").flatMap((g) => learningCard(g, today) ?? []);
  const wishes = learning.filter((g) => g.stage === "wish");
  const paused = learning.filter((g) => g.stage === "paused");
  const learned = learning.filter((g) => g.stage === "done");
  const thisYear = reading.years.find((y) => y.year === year)?.books ?? [];
  const booksGoal = life.find((g) => g.year === year && g.metric === "books" && g.status !== "abandoned");

  return (
    <div className="stack">
      <div className="row" style={{ alignItems: "flex-end", flexWrap: "wrap" }}>
        <div>
          <h1 className="page-title">Objectifs perso</h1>
          <p className="page-intro">Ta lecture, comptée depuis la bibliothèque, ce que tu apprends, et tes objectifs de l&apos;année.</p>
        </div>
        <AddMenu
          entries={[
            {
              id: "ajouter-apprentissage",
              label: "Ajouter à apprendre",
              title: "Ajouter à apprendre",
              wide: true,
              content: (
                <>
                  <LearningForm
                    kinds={LEARNING_KIND_IDS.map((k) => ({ id: k, label: LEARNING_KINDS[k] }))}
                    stages={LEARNING_STAGE_IDS.filter((st) => st === "wish" || st === "active").map((st) => ({
                      id: st,
                      label: LEARNING_STAGES[st],
                    }))}
                  />
                </>
              ),
            },
          ]}
        />
      </div>
      <div className="g">
        <Panel id="lecture" title={`Lecture ${year}`} aside={<Link href="/inventaire/bibliotheque">Bibliothèque</Link>} span={6}>
          <p style={{ marginTop: 0 }}>
            <strong>{thisYear.length}</strong> {thisYear.length > 1 ? "livres lus" : "livre lu"}
            {booksGoal ? ` sur ${booksGoal.target.toLocaleString("fr-BE")} visés` : ""}
            <span className="tiny soft">
              {" "}
              · {reading.reading.length} en cours · {reading.toRead} à lire
            </span>
          </p>
          {!booksGoal && (
            <p className="tiny soft">
              Pas d&apos;objectif de lecture pour {year} : <Link href={`/hall-of-fame/objectifs?annee=${year}#ajouter`}>en fixer un</Link>.
            </p>
          )}
          {thisYear.length === 0 ? (
            <Empty>Aucun livre noté « lu » en {year}. Note-le dans la bibliothèque, avec sa date de fin.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {thisYear.map((book) => (
                <li key={book.id} className="row" style={{ flexWrap: "wrap" }}>
                  <span>
                    <Link href={`/inventaire/livres/${book.id}`}>{book.title}</Link>
                    {book.authors.length > 0 && <span className="tiny soft"> · {book.authors.join(", ")}</span>}
                  </span>
                  <span className="mono tiny">{formatDay(book.finishedOn!)}</span>
                </li>
              ))}
            </ul>
          )}
          {reading.undated.length > 0 && (
            <p className="tiny soft">
              {reading.undated.length} {reading.undated.length > 1 ? "livres lus n'ont" : "livre lu n'a"} pas de date de fin : sans date, un
              livre ne compte dans aucune année.
            </p>
          )}
        </Panel>
        <Panel id="en-cours-de-lecture" title="En cours de lecture" aside={<b>{reading.reading.length}</b>} span={6}>
          <ReadingNow books={reading.reading} />
        </Panel>
        <Panel id="lecture-passee" title="Années passées" span={12}>
          {reading.years.filter((y) => y.year !== year).length === 0 ? (
            <Empty>Aucune lecture datée avant {year}.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {reading.years
                .filter((y) => y.year !== year)
                .map((y) => (
                  <li key={y.year} className="row">
                    <span>{y.year}</span>
                    <span className="mono">
                      {y.books.length} {y.books.length > 1 ? "livres" : "livre"}
                    </span>
                  </li>
                ))}
            </ul>
          )}
        </Panel>
        <Panel id="apprendre" title="Apprendre" aside={<b>{learningNow.length}</b>} span={6}>
          <ObjectiveList cards={learningNow} empty="Aucun apprentissage en cours." />
          {paused.length > 0 && (
            <>
              <h3 className="plan-side-sub">En pause</h3>
              <ul className="list" style={{ gap: 6 }}>
                {paused.map((g) => (
                  <li key={g.id} className="row" style={{ flexWrap: "wrap" }}>
                    <Link href={`/objectifs/perso/apprendre/${g.id}`}>{g.title}</Link>
                    <span className="cluster">
                      <LearningStageButton id={g.id} stage="active" label="Je reprends" title={g.title} />
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
          {learned.length > 0 && (
            <>
              <h3 className="plan-side-sub">Acquis</h3>
              <ul className="list" style={{ gap: 6 }}>
                {learned.map((g) => (
                  <li key={g.id} className="row" style={{ flexWrap: "wrap" }}>
                    <Link href={`/objectifs/perso/apprendre/${g.id}`}>{g.title}</Link>
                    <span className="mono tiny">{g.finishedOn ? formatDay(g.finishedOn) : ""}</span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Panel>
        <Panel id="a-apprendre" title="À apprendre un jour" aside={<b>{wishes.length}</b>} span={6}>
          {wishes.length === 0 ? (
            <Empty>Ta liste d&apos;envies est vide.</Empty>
          ) : (
            <ul className="list" style={{ gap: 6 }}>
              {wishes.map((g) => (
                <li key={g.id} className="row" style={{ flexWrap: "wrap" }}>
                  <span>
                    <Link href={`/objectifs/perso/apprendre/${g.id}`}>{g.title}</Link>
                    <span className="tiny soft"> · {LEARNING_KINDS[g.kind]}</span>
                  </span>
                  <span className="cluster">
                    <LearningStageButton id={g.id} stage="active" label="Je commence" title={g.title} />
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Panel>
        <Panel id="annee" title="Objectifs de l'année" aside={<Link href={`/hall-of-fame/objectifs?annee=${year}`}>Gérer</Link>} span={12}>
          <ObjectiveList cards={perso} empty="Aucun objectif de l'année." />
        </Panel>
      </div>
    </div>
  );
}
