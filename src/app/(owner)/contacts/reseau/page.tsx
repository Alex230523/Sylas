import Link from "@/components/link";
import { MapHeader } from "@/components/crm/map-tabs";
import { NetworkGraph } from "@/components/crm/network-graph";
import { NetworkToday } from "@/components/crm/network-today";
import { NetworkCircles } from "@/components/crm/network-circles";
import { NetworkOrganizations } from "@/components/crm/network-organizations";
import { NetworkGroups } from "@/components/crm/network-groups";
import { LinkButton, LinkButtons, Panel } from "@/components/hud";
import { cityOf, contactsMap, type MapFilter } from "@/domains/crm/geography";
import { myNetwork } from "@/domains/crm/network";
import { LEVEL_LABEL, UNKNOWN_LABEL, type Level } from "@/domains/crm/network-proximity";
import { listPeople } from "@/domains/crm/people";
import { listTouches } from "@/domains/crm/touch";
import { localDate } from "@/lib/time";
import { getPool } from "@/server/runtime";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Ma carte" };
export const dynamic = "force-dynamic";

/**
 * Communication V7, étape 09B (C10) : « Mon réseau ». Toi au centre, tes cercles en zones, cinq couronnes de
 * proximité suggérées et explicables, que tu peux fixer. Les couronnes 1 à 4 sont dessinées ; la couronne
 * extérieure et « À préciser » sont comptées et listées, pour rester lisible avec un grand carnet.
 *
 * « Ma carte », vue Liens (29/12/2026) : la carte et, à côté, « À faire avec ton réseau » (rappels dépassés,
 * anniversaires proches, questions). Les rappels sont ceux de « Relations à entretenir » : aucune seconde saisie.
 */
const BIRTHDAY_DAYS = 14;

const KIND = { perso: "domicile", travail: "travail", autre: "autre" } as const;

export default async function NetworkPage({ searchParams }: { searchParams: Promise<{ ville?: string; filtre?: string }> }) {
  await requireOwnerPage();
  const pool = getPool();
  const today = localDate();
  // Étape 3 : « Voir leurs liens » depuis une ville de la vue Lieux. La clé est relue dans le carnet, jamais crue.
  const { ville, filtre } = await searchParams;
  const filter: MapFilter = filtre === "perso" || filtre === "travail" ? filtre : "tout";
  const city = ville && ville.length <= 200 ? cityOf(await contactsMap(pool, filter), ville) : null;
  const back = `/contacts/carte${filter === "tout" ? "" : `?filtre=${filter}`}`;
  const [view, touches, soon] = await Promise.all([
    myNetwork(pool),
    listTouches(pool, { today }),
    listPeople(pool, { birthdayWithinDays: BIRTHDAY_DAYS, sort: "birthday", limit: 4 }),
  ]);
  const people = view.nodes.filter((n) => n.kind === "person");
  const byLevel = ([1, 2, 3, 4] as Level[]).map((level) => ({ level, people: people.filter((p) => p.level === level) }));
  const outer = view.periphery.filter((p) => p.level === 5);
  const unknown = view.periphery.filter((p) => p.level === null);
  const groupLabel = new Map(view.groups.map((g) => [g.key, g.label]));

  return (
    <div className="stack">
      <MapHeader current="liens">
        Toi au centre, tes cercles autour. La distance est une suggestion tirée des faits ; choisis une bulle pour savoir pourquoi, et ton
        choix l&apos;emporte toujours.
      </MapHeader>
      <LinkButtons label="Autour de la carte">
        <LinkButton href="/contacts/reseau/chemins">Qui connaît qui</LinkButton>
        <LinkButton href="/contacts/competences">Compétences</LinkButton>
      </LinkButtons>

      <NetworkGraph
        mode="me"
        nodes={view.nodes}
        edges={view.edges}
        zones={view.zones}
        rings={view.rings}
        groups={view.groups}
        projects={view.projects}
        circles={view.circles}
        periphery={view.periphery}
        centerId="moi"
        spotlight={
          city && {
            label: `À ${city.name} (${city.country})`,
            note: "D'après les adresses actuelles du carnet. Les liens dessinés sont ceux que tu as validés.",
            people: city.people.map((p) => ({ id: p.id, label: p.name, detail: p.kinds.map((k) => KIND[k]).join(", ") })),
            back: { href: back, label: "Retour à la vue Lieux" },
          }
        }
        touches={Object.fromEntries(
          touches.map((t) => [t.personId, { days: t.days, resetOn: t.resetOn, reason: t.reason, state: t.state, dueOn: t.dueOn }]),
        )}
        side={
          <NetworkToday
            touches={touches}
            birthdays={soon.map((p) => ({ id: p.id, name: p.displayName, inDays: p.nextBirthday!.inDays, age: p.nextBirthday!.age }))}
            questions={view.questions}
            today={today}
          />
        }
      />

      <Panel id="liste-reseau" title="Le réseau en liste" aside={<b>{people.length + view.periphery.length}</b>} span={12}>
        <div className="stack">
          {byLevel.map(({ level, people: list }) => (
            <section key={level} aria-labelledby={`couronne-${level}`}>
              <h3 id={`couronne-${level}`} className="lbl tiny">
                <span>{LEVEL_LABEL[level]}</span> <b>{list.length}</b>
              </h3>
              {list.length === 0 ? (
                <p className="tiny muted">Personne.</p>
              ) : (
                <ul className="cluster" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                  {list.map((p) => (
                    <li key={p.id}>
                      <Link href={`/contacts/${p.id}?fiche=relationnelle`}>{p.label}</Link>
                      <span className="tiny muted">
                        {" "}
                        ({p.groups[0] ? groupLabel.get(p.groups[0]) : "sans cercle"}
                        {p.manual ? ", choisie à la main" : ""}
                        {p.moved ? ", bulle déplacée" : ""})
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          ))}
          {[
            { id: "couronne-5", title: LEVEL_LABEL[5], list: outer },
            { id: "a-preciser", title: UNKNOWN_LABEL, list: unknown },
          ].map((block) => (
            <details key={block.id}>
              <summary className="lbl tiny" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
                <span>{block.title}</span>&nbsp;<b>{block.list.length}</b>
              </summary>
              <ul className="cluster" style={{ listStyle: "none", margin: 0, padding: 0 }}>
                {block.list.map((p) => (
                  <li key={p.id}>
                    <Link href={`/contacts/${p.id}?fiche=relationnelle`}>{p.label}</Link>
                  </li>
                ))}
              </ul>
            </details>
          ))}
          {view.edges.length > 0 && (
            <details>
              <summary className="lbl tiny" style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
                <span>Liens entre ces personnes</span>&nbsp;<b>{view.edges.length}</b>
              </summary>
              <ul className="list tiny" style={{ gap: 4 }}>
                {view.edges.map((e) => (
                  <li key={e.id}>
                    {e.text} <span className="muted">· {e.detail}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      </Panel>

      <Panel
        id="tes-groupes"
        title="Tes groupes"
        aside={<b>{view.circles.length + view.organizations.filter((o) => o.onNetwork).length}</b>}
        span={12}
      >
        <NetworkCircles circles={view.circles} otherLists={view.otherLists} />
        <NetworkOrganizations organizations={view.organizations} />
      </Panel>

      <Panel id="groupes-reseau" title="Importance des groupes pour toi" aside={<b>{view.groups.length}</b>} span={12}>
        <p className="tiny muted" style={{ marginBottom: 8 }}>
          Indépendante du volume d&apos;échanges : elle change seulement le trait de la zone (tirets longs, courts ou points).
        </p>
        <NetworkGroups groups={view.groups} />
      </Panel>
    </div>
  );
}
