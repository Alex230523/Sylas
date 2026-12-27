"use client";

import Link from "@/components/link";
import { useEffect, useMemo, useState } from "react";
import type { Evolution, EvolutionPerson } from "@/domains/crm/evolution";
import { activeOn, monthAt, referenceDay } from "@/domains/crm/evolution-time";
import { LEVEL_LABEL, LEVELS, type Level } from "@/domains/crm/network-proximity";
import styles from "./evolution.module.css";

/**
 * « Évolution » (Communication V7, étape 09D) : une date active, une lecture lancée par Alex seulement, un angle fixe
 * par personne et une distance qui suit les faits du moment. En mode réduit, chaque étape est instantanée. La
 * chronologie en liste dit la même chose que le dessin.
 */
const RADIUS: Record<Level, number> = { 1: 120, 2: 195, 3: 270, 4: 345, 5: 420 };
const FADED_RADIUS = 455;
const MONTH = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" });
const monthLabel = (month: string) => MONTH.format(new Date(`${month}-15T12:00:00Z`));
const short = (name: string) => (name.length > 22 ? `${name.slice(0, 21)}…` : name);
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");

function levelAt(p: EvolutionPerson, month: number): Level | null {
  let level: Level | null = null;
  for (const l of p.levels) {
    if (l.month > month) break;
    level = l.level;
  }
  return level;
}

export function NetworkEvolution({ evolution: e }: { evolution: Evolution }) {
  const last = e.months - 1;
  const [index, setIndex] = useState(last);
  const [unit, setUnit] = useState<"mois" | "annee">("mois");
  const [playing, setPlaying] = useState(false);
  const [filters, setFilters] = useState({ q: "", group: "" });
  const [undated, setUndated] = useState(false);
  const [scale, setScale] = useState(1);

  const month = monthAt(e.firstMonth, index);
  const day = referenceDay(month, e.today);
  // Par année : décembre de l'année voisine, borné au premier et au dernier mois.
  const step = (from: number, direction: 1 | -1) => {
    if (unit === "mois") return Math.min(last, Math.max(0, from + direction));
    const m = Number(monthAt(e.firstMonth, from).slice(5, 7));
    const toDecember = 12 - m;
    const target = direction === 1 ? from + (toDecember || 12) : from - (m === 12 ? 12 : m);
    return Math.min(last, Math.max(0, target));
  };

  useEffect(() => {
    if (!playing) return;
    const timer = setTimeout(() => {
      const next = step(index, 1);
      setIndex(next);
      if (next >= last) setPlaying(false);
    }, 900);
    return () => clearTimeout(timer);
  });

  const positions = useMemo(
    () =>
      new Map(
        e.people
          .filter((p) => p.start <= index)
          .map((p) => {
            const level = levelAt(p, index);
            const r = level ? RADIUS[level] : FADED_RADIUS;
            return [p.id, { person: p, level, x: r * Math.cos(p.angle), y: r * Math.sin(p.angle) }] as const;
          }),
      ),
    [e.people, index],
  );
  const q = filters.q.trim().toLowerCase();
  const matches = (p: EvolutionPerson) => (!q || p.label.toLowerCase().includes(q)) && (!filters.group || p.group === filters.group);
  const visible = [...positions.values()].filter((p) => matches(p.person));
  const shown = new Set(visible.map((v) => v.person.id));
  const edges = e.edges.filter((l) => l.from <= day && shown.has(l.a) && shown.has(l.b));
  const undatedLinks = undated ? e.undated.filter((u) => u.people.length === 2 && u.people.every((id) => shown.has(id))) : [];
  const facts = e.facts.filter((f) => !q || f.text.toLowerCase().includes(q));
  const years = useMemo(() => [...new Set(facts.map((f) => f.day.slice(0, 4)))].reverse(), [facts]);
  const go = (value: number) => {
    setPlaying(false);
    setIndex(Math.min(last, Math.max(0, value)));
  };
  const size = 1000 / scale;

  return (
    <div className="stack">
      <h2 className={styles.date} aria-live={playing ? "off" : "polite"}>
        {index === last ? "Aujourd'hui" : monthLabel(month)}
        <span className="tiny muted">
          {" "}
          · {visible.length} personne{visible.length > 1 ? "s" : ""}
        </span>
      </h2>
      <form className="cluster" role="search" aria-label="Filtres de l'évolution" onSubmit={(event) => event.preventDefault()}>
        <label className="field">
          <span>Personne</span>
          <input className="input" value={filters.q} onChange={(event) => setFilters({ ...filters, q: event.target.value })} />
        </label>
        <label className="field">
          <span>Premier cercle daté</span>
          <select className="select" value={filters.group} onChange={(event) => setFilters({ ...filters, group: event.target.value })}>
            <option value="">Tous</option>
            {e.sectors.map((s) => (
              <option key={s.group} value={s.group}>
                {s.label}
              </option>
            ))}
          </select>
        </label>
        <label className="cluster" style={{ minHeight: 44 }}>
          <input type="checkbox" checked={undated} onChange={(event) => setUndated(event.target.checked)} /> Montrer ce qui n&apos;a pas de
          date ({e.undated.length})
        </label>
      </form>

      <div className={styles.frame}>
        <div className={styles.zoom} role="toolbar" aria-label="Zoom">
          <button type="button" className="btn small" onClick={() => setScale((s) => Math.min(4, s * 1.4))}>
            Zoom avant
          </button>
          <button type="button" className="btn small" onClick={() => setScale((s) => Math.max(1, s / 1.4))}>
            Zoom arrière
          </button>
        </div>
        <svg
          viewBox={`${-size / 2} ${-size / 2} ${size} ${size}`}
          className={styles.svg}
          role="img"
          aria-label={`Ton réseau en ${monthLabel(month)} : ${visible.length} personnes. Le détail est dans la liste.`}
        >
          {LEVELS.map((l) => (
            <circle key={l} r={RADIUS[l]} fill="none" stroke="var(--border)" strokeDasharray="2 6" />
          ))}
          {e.sectors.map((s) => {
            const count = visible.filter((v) => v.person.group === s.group).length;
            // Au bord du secteur, là où personne n'est placé : le nom ne passe jamais sous une personne.
            const middle = s.start + 0.06;
            return (
              <text
                key={s.group}
                className={styles.sector}
                data-off={count === 0 || undefined}
                x={480 * Math.cos(middle)}
                y={480 * Math.sin(middle)}
                textAnchor={Math.cos(middle) > 0.3 ? "end" : Math.cos(middle) < -0.3 ? "start" : "middle"}
              >
                {s.label} · {count}
              </text>
            );
          })}
          {visible.map(({ person: p, x, y }) => {
            const role = p.roles.some((r) => activeOn(r, day));
            const ended = !role && p.roles.some((r) => r.from <= day);
            return role || ended ? <Line key={p.id} a={{ x: 0, y: 0 }} b={{ x, y }} ended={ended} /> : null;
          })}
          {edges.map((l) => (
            <Line key={l.id} a={positions.get(l.a)!} b={positions.get(l.b)!} ended={!activeOn(l, day)} strong />
          ))}
          {undatedLinks.map((u) => (
            <Line key={u.id} a={positions.get(u.people[0]!)!} b={positions.get(u.people[1]!)!} undated />
          ))}
          <circle r={30} fill="var(--accent)" />
          <text textAnchor="middle" dy="5" className={styles.me}>
            Toi
          </text>
          {visible.map(({ person: p, level, x, y }) => (
            <g
              key={p.id}
              className={styles.node}
              data-faded={level === null || undefined}
              style={{ transform: `translate(${x}px, ${y}px)` }}
            >
              <title>{p.label}</title>
              <circle r={16} />
              <text textAnchor="middle" dy="4" className={styles.initials}>
                {initials(p.label)}
              </text>
              {(scale >= 1.6 || visible.length <= 30 || (level !== null && level <= 2)) && (
                <text textAnchor="middle" y={30} className={styles.name}>
                  {short(p.label)}
                </text>
              )}
            </g>
          ))}
        </svg>
      </div>

      <details className="tiny">
        <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>Légende</summary>
        <ul className="list" style={{ gap: 4 }}>
          <li>Du centre vers le bord : {LEVELS.map((l) => LEVEL_LABEL[l]).join(", ")}, d&apos;après les faits de l&apos;époque.</li>
          <li>Personne estompée au bord : connue, mais sans fait récent à cette date.</li>
          <li>Trait plein : rôle ou lien en cours ; en tirets pâles : terminé ; en pointillés : sans date (sur demande).</li>
          <li>Tes choix d&apos;aujourd&apos;hui (couronne fixée, « importante », étiquettes) ne sont pas projetés dans le passé.</li>
        </ul>
        {e.notDrawn > 0 && (
          <p className="muted">
            {e.notDrawn} autre{e.notDrawn > 1 ? "s personnes" : " personne"} avec des dates : dans la chronologie, pas dans le dessin (150
            au plus).
          </p>
        )}
      </details>

      <div className={styles.bar} role="group" aria-label="Lecture dans le temps">
        <div className={styles.buttons}>
          <button
            type="button"
            className="btn small primary"
            onClick={() => {
              // Lancer depuis la fin repart du début.
              if (!playing && index >= last) setIndex(0);
              setPlaying(!playing);
            }}
            disabled={last === 0}
          >
            {playing ? "Pause" : "Lecture"}
          </button>
          <button type="button" className="btn small" onClick={() => go(step(index, -1))} disabled={index === 0}>
            <Compact long="Période précédente" short="‹" />
          </button>
          <button type="button" className="btn small" onClick={() => go(step(index, 1))} disabled={index === last}>
            <Compact long="Période suivante" short="›" />
          </button>
          <label className="cluster tiny">
            <span className={styles.wide}>Par</span>
            <select
              className="select"
              aria-label="Par mois ou par année"
              value={unit}
              onChange={(event) => setUnit(event.target.value as "mois" | "annee")}
              style={{ width: "auto" }}
            >
              <option value="mois">mois</option>
              <option value="annee">année</option>
            </select>
          </label>
          <button type="button" className="btn small" onClick={() => go(last)} disabled={index === last}>
            <Compact long="Retour à aujourd'hui" short="Auj." />
          </button>
          <Link className="btn small" href="/contacts/reseau">
            <Compact long="Quitter" short="✕" />
          </Link>
        </div>
        <input
          type="range"
          className={styles.range}
          aria-label="Date"
          aria-valuetext={index === last ? "Aujourd'hui" : monthLabel(month)}
          min={0}
          max={last}
          step={1}
          value={index}
          disabled={last === 0}
          onKeyDown={(event) => {
            if (unit !== "annee") return;
            const direction = { ArrowRight: 1, ArrowUp: 1, ArrowLeft: -1, ArrowDown: -1 }[event.key] as 1 | -1 | undefined;
            if (!direction) return;
            event.preventDefault();
            go(step(index, direction));
          }}
          onChange={(event) => go(Number(event.target.value))}
        />
      </div>

      <section aria-labelledby="chronologie" className="stack">
        <h2 id="chronologie" className="lbl">
          Chronologie <span className="tiny muted">{facts.length}</span>
        </h2>
        {years.map((year) => {
          const list = facts.filter((f) => f.day.startsWith(year)).reverse();
          return (
            <details key={year} open={year === month.slice(0, 4) || undefined}>
              <summary style={{ cursor: "pointer", minHeight: 44, display: "flex", alignItems: "center" }}>
                {year} · {list.length} fait{list.length > 1 ? "s" : ""}
              </summary>
              <ul className="list" style={{ gap: 6 }}>
                {list.map((f, i) => (
                  <li key={`${f.day}-${i}`} className="row">
                    <span>
                      <span className="mono tiny">
                        {f.approximate ? "vers le " : ""}
                        {f.day}
                      </span>{" "}
                      {f.text}
                    </span>
                    <button type="button" className="btn small" onClick={() => go(f.month)}>
                      Voir<span className="sr"> le réseau à cette date : {f.text}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          );
        })}
        {undated && (
          <section aria-labelledby="sans-date">
            <h3 id="sans-date" className="lbl tiny">
              Sans date
            </h3>
            <ul className="list" style={{ gap: 6 }}>
              {e.undated.map((u) => (
                <li key={u.id}>
                  {u.text} <span className="tiny muted">· {u.detail}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </section>
    </div>
  );
}

type Point = { x: number; y: number };
/** Un trait dont les deux bouts suivent les personnes. Un lien entre deux personnes est courbé : il se distingue du rayon vers toi. */
function Line({ a, b, ended, strong, undated }: { a: Point; b: Point; ended?: boolean; strong?: boolean; undated?: boolean }) {
  const bend = strong || undated ? 0.14 : 0;
  const middle = { x: (a.x + b.x) / 2 + (b.y - a.y) * bend, y: (a.y + b.y) / 2 + (a.x - b.x) * bend };
  const d = `M ${a.x} ${a.y} Q ${middle.x} ${middle.y} ${b.x} ${b.y}`;
  return (
    <path
      className={styles.line}
      data-ended={ended || undefined}
      data-strong={strong || undefined}
      data-undated={undated || undefined}
      style={{ d: `path("${d}")` } as React.CSSProperties}
      d={d}
    />
  );
}

/** Le libellé entier, ou un signe sur téléphone : le nom lu par un lecteur d'écran reste le même. */
function Compact({ long, short: sign }: { long: string; short: string }) {
  return (
    <>
      <span className={styles.wide}>{long}</span>
      <span className={styles.narrow} aria-hidden="true">
        {sign}
      </span>
    </>
  );
}
