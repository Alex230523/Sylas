"use client";

import { useState } from "react";
import { describeMeasure, formatMeasureValue, measureState, measureTarget, type HabitMeasure } from "@/domains/journal/format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { useInstant } from "../use-instant";

/**
 * Journal et habitudes (lot 5, ADR 0029) : cocher les habitudes du jour,
 * écrire l'entrée du soir (humeur et texte), photographier la journée à
 * nouveau, créer et modifier une habitude.
 */
const MOODS = ["Difficile", "Bof", "Correcte", "Bonne", "Excellente"];

export type HabitCheck = {
  id: string;
  name: string;
  state: "done" | "undone" | "none";
  automatic: boolean;
  scheduled: boolean;
  /** Aujourd'hui est l'un de ses jours prévus (plan unique 03). */
  planned?: boolean;
  detail: string;
  /**
   * Plan unique 23 : ce que l'habitude mesure, le jour noté (la veille au soir pour le dernier
   * écran) et la valeur, ou null si rien n'est noté. Absent pour une habitude sans mesure.
   */
  measure?: { kind: HabitMeasure; day: string; value: number | null } | null;
};

/**
 * `compact` (Aujourd'hui, style Givre) : les habitudes simples deviennent une grille de pastilles, le nom dessous ;
 * une habitude mesurée garde sa ligne entière, avec sa jauge et sa saisie.
 */
export function HabitChecklist({ day, habits, compact = false }: { day: string; habits: HabitCheck[]; compact?: boolean }) {
  // `writing` et non `busy` : les cases se cochent à la suite, sans attendre la relecture de la page.
  const { writing: busy, error, run } = useAction();
  // La case répond tout de suite ; le serveur confirme derrière, un échec la remet comme elle était.
  const instant = useInstant<boolean>(habits);
  const check = async (id: string, done: boolean) => {
    instant.choose(id, done);
    const ok = await run(() => api(`/api/journal/habitudes/${id}/coche`, { method: "PUT", body: { day, done } }));
    if (!ok) instant.undo(id);
  };
  return (
    <div className="stack" style={{ gap: 4 }}>
      <ul className={compact ? "list habit-circles" : "list"} style={{ gap: compact ? undefined : 0 }}>
        {habits.map((h) => {
          const done = instant.value(h.id, h.state === "done");
          return (
            <li key={h.id} className="task" data-measured={h.measure ? "" : undefined}>
              <button type="button" className="check" aria-pressed={done} disabled={busy} onClick={() => void check(h.id, !done)}>
                <span aria-hidden="true">{done ? "✓" : ""}</span>
                <span className="sr">{done ? `Décocher ${h.name}` : `Cocher ${h.name}`}</span>
              </button>
              <div className="task-main">
                <span className="task-title">{h.name}</span>
                <span className="task-meta">
                  {h.detail}
                  {h.automatic && done ? " · cochée seule" : ""}
                  {!h.scheduled ? " · pas prévue aujourd'hui" : ""}
                  {h.planned ? " · jour prévu" : ""}
                </span>
                {h.measure && <HabitMeasureLine habit={h} measure={h.measure} />}
              </div>
            </li>
          );
        })}
      </ul>
      <Feedback error={error} />
    </div>
  );
}

/**
 * Jauge et quantité d'une habitude mesurée (plan unique 23, maquette M4) : « 5 / 10 pages »,
 * ou « Hier soir : 00 h 15 » pour le dernier écran, et une saisie courte. Les minutes d'Apple
 * Santé n'ont pas de ligne ici : elles se lisent dans l'historique, après reconfirmation.
 */
function HabitMeasureLine({ habit, measure }: { habit: HabitCheck; measure: NonNullable<HabitCheck["measure"]> }) {
  const { busy, error, run } = useAction();
  const [open, setOpen] = useState(false);
  const m = measure.kind;
  const bedtime = m.kind === "bedtime";
  const target = measureTarget(m);
  const value = measure.value;
  const quantity =
    value === null
      ? bedtime
        ? "Hier soir : pas noté"
        : `Pas encore noté · cible ${describeMeasure(m)}`
      : bedtime
        ? `Hier soir : ${formatMeasureValue(m, value)} · ${measureState(m, value) === "done" ? "à temps" : "trop tard"}`
        : `${formatMeasureValue(m, value).replace(/ (pages?|min)$/, "")} / ${describeMeasure(m)}`;
  const save = (body: Record<string, unknown>) =>
    run(() => api(`/api/journal/habitudes/${habit.id}/mesure`, { method: "PUT", body: { day: measure.day, ...body } }));
  return (
    <div className="habit-measure">
      <div className="cluster" style={{ gap: 8 }}>
        {!bedtime && (
          <meter
            min={0}
            max={target}
            low={target / 2}
            high={target}
            optimum={target}
            value={Math.min(value ?? 0, target)}
            aria-hidden="true"
          />
        )}
        <span className="tiny mono">{quantity}</span>
        <button type="button" className="btn small" aria-expanded={open} onClick={() => setOpen(!open)}>
          {value === null ? "Noter" : "Corriger"}
          <span className="sr"> {habit.name}</span>
        </button>
      </div>
      {open && (
        <form
          className="cluster"
          style={{ gap: 6 }}
          onSubmit={submitHandler(async (data) => {
            const raw = String(data.get("value") ?? "").replace(",", ".");
            const ok = await save(bedtime ? { time: raw } : { value: Number(raw) });
            if (ok) setOpen(false);
          })}
        >
          <label className="field" style={{ maxWidth: 160 }}>
            <span className="tiny">{bedtime ? "Dernier écran hier soir" : m.kind === "pages" ? "Pages lues" : "Minutes"}</span>
            {bedtime ? (
              <input className="input mono" name="value" type="time" required defaultValue={value === null ? "" : clock(value)} />
            ) : (
              <input
                className="input mono"
                name="value"
                inputMode="decimal"
                required
                pattern="[0-9]+([.,][0-9]+)?"
                defaultValue={value === null ? "" : String(value).replace(".", ",")}
              />
            )}
          </label>
          <button type="submit" className="btn small primary" disabled={busy}>
            Enregistrer
          </button>
          {value !== null && (
            <button
              type="button"
              className="btn small"
              disabled={busy}
              onClick={() => void save({ value: null }).then((ok) => ok && setOpen(false))}
            >
              Effacer
            </button>
          )}
        </form>
      )}
      <Feedback error={error} />
    </div>
  );
}

/** 1455 → « 00:15 », pour remplir le champ heure. */
function clock(value: number): string {
  const v = Math.round(value) % 1440;
  return `${String(Math.floor(v / 60)).padStart(2, "0")}:${String(v % 60).padStart(2, "0")}`;
}

export function EntryEditor({ day, mood, text, isToday }: { day: string; mood: number | null; text: string | null; isToday: boolean }) {
  const { busy, error, notice, run } = useAction();
  const [current, setCurrent] = useState<number | null>(mood);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        await run(
          () => api(`/api/journal/${day}`, { method: "PUT", body: { text: String(data.get("text") ?? ""), mood: current } }),
          "Journal enregistré.",
        );
      })}
    >
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0, gap: 4 }}>
        <legend className="tiny muted">{isToday ? "Humeur du jour" : "Humeur de ce jour-là"}</legend>
        <div className="cluster" style={{ gap: 4 }}>
          {MOODS.map((label, i) => (
            <button
              key={label}
              type="button"
              className={current === i + 1 ? "btn small primary" : "btn small"}
              aria-pressed={current === i + 1}
              onClick={() => setCurrent(current === i + 1 ? null : i + 1)}
            >
              <span className="mono" aria-hidden="true">
                {i + 1}
              </span>{" "}
              {label}
            </button>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span>{isToday ? "Ta journée, en quelques mots" : "Ce jour-là, en quelques mots"}</span>
        <textarea className="input textarea" name="text" rows={8} maxLength={20000} defaultValue={text ?? ""} />
      </label>
      <p className="tiny soft">Chiffré dans la base ; jamais envoyé à Claude ni montré dans une notification.</p>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

export function CaptureDayButton({ day }: { day: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 4 }}>
      <div>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void run(() => api(`/api/journal/${day}/journee`, { body: {} }), "Journée mise à jour.")}
        >
          Mettre à jour la journée
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

// ── Habitudes ─────────────────────────────────────────────────────────

type Option = { id: string; label: string };

export type HabitRow = {
  id: string;
  name: string;
  frequency: "daily" | "weekdays" | "weekly";
  weekdays: number[];
  timesPerWeek: number | null;
  plannedWeekdays: number[];
  autoRule:
    | { kind: "workout"; sport: string | null; minMinutes: number }
    | { kind: "sleep"; minHours: number }
    | { kind: "steps"; min: number }
    | { kind: "mindful"; minMinutes: number }
    | null;
  measure: HabitMeasure | null;
};

const DAYS = ["lun.", "mar.", "mer.", "jeu.", "ven.", "sam.", "dim."];

function HabitFields({ habit, sports }: { habit?: HabitRow; sports: Option[] }) {
  const [frequency, setFrequency] = useState(habit?.frequency ?? "daily");
  const [rule, setRule] = useState<string>(habit?.autoRule?.kind ?? "");
  const auto = habit?.autoRule;
  const measure = habit?.measure ?? null;
  const [measureKind, setMeasureKind] = useState<string>(measure?.kind ?? "");
  return (
    <div className="stack">
      <label className="field">
        <span>Habitude</span>
        <input className="input" name="name" required maxLength={80} defaultValue={habit?.name ?? ""} placeholder="Lire 10 pages" />
      </label>
      <label className="field">
        <span>Fréquence</span>
        <select
          className="select"
          name="frequency"
          value={frequency}
          onChange={(e) => setFrequency(e.target.value as HabitRow["frequency"])}
        >
          <option value="daily">Chaque jour</option>
          <option value="weekdays">Certains jours</option>
          <option value="weekly">Un nombre de fois par semaine</option>
        </select>
      </label>
      {frequency === "weekdays" && (
        <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="tiny muted">Jours</legend>
          {DAYS.map((d, i) => (
            <label key={d} className="toggle">
              <input type="checkbox" name={`jour-${i + 1}`} defaultChecked={habit?.weekdays.includes(i + 1)} /> {d}
            </label>
          ))}
        </fieldset>
      )}
      {/* Plan unique 03 : les jours où Alex compte la faire, à part de la fréquence (Salle, Course…). */}
      <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="tiny muted">Jours prévus (facultatif, la fréquence ne change pas)</legend>
        {DAYS.map((d, i) => (
          <label key={d} className="toggle">
            <input type="checkbox" name={`prevu-${i + 1}`} defaultChecked={habit?.plannedWeekdays.includes(i + 1)} /> {d}
          </label>
        ))}
      </fieldset>
      {frequency === "weekly" && (
        <label className="field" style={{ maxWidth: 200 }}>
          <span>Fois par semaine</span>
          <input className="input mono" name="timesPerWeek" type="number" min={1} max={7} defaultValue={habit?.timesPerWeek ?? 3} />
        </label>
      )}
      {/* Plan unique 23 : la cible est celle qu'Alex choisit ; aucune valeur n'est imposée. */}
      <label className="field">
        <span>Se mesure</span>
        <select className="select" name="measure" value={measureKind} onChange={(e) => setMeasureKind(e.target.value)}>
          <option value="">Non, elle se coche</option>
          <option value="pages">En pages lues</option>
          <option value="minutes">En minutes</option>
          <option value="bedtime">À l&apos;heure du dernier écran</option>
        </select>
      </label>
      {(measureKind === "pages" || measureKind === "minutes") && (
        <div className="form-grid">
          <label className="field">
            <span>{measureKind === "pages" ? "Cible (pages par jour)" : "Cible (minutes par jour)"}</span>
            <input
              className="input mono"
              name="measureTarget"
              type="number"
              min={1}
              max={measureKind === "pages" ? 2000 : 600}
              required
              defaultValue={measure && measure.kind === measureKind ? measure.target : ""}
            />
          </label>
          {measureKind === "minutes" && (
            <label className="field">
              <span>Minutes lues</span>
              <select className="select" name="measureSource" defaultValue={measure?.kind === "minutes" ? measure.source : "saisie"}>
                <option value="saisie">Notées à la main</option>
                <option value="apple_sante">Dans Apple Santé (pleine conscience)</option>
              </select>
            </label>
          )}
        </div>
      )}
      {measureKind === "bedtime" && (
        <label className="field" style={{ maxWidth: 220 }}>
          <span>Plus d&apos;écran après</span>
          <input
            className="input mono"
            name="measureTime"
            type="time"
            required
            defaultValue={measure?.kind === "bedtime" ? measure.target : ""}
          />
        </label>
      )}
      <label className="field">
        <span>Cochée seule</span>
        <select className="select" name="rule" value={rule} onChange={(e) => setRule(e.target.value)}>
          <option value="">Non, je la coche moi-même</option>
          <option value="workout">Après une séance de sport</option>
          <option value="sleep">Après une nuit assez longue (Apple Santé)</option>
          <option value="steps">À partir d&apos;un nombre de pas (Apple Santé)</option>
          <option value="mindful">Après de la pleine conscience (Apple Santé)</option>
        </select>
      </label>
      {rule === "workout" && (
        <div className="form-grid">
          <label className="field">
            <span>Sport</span>
            <select className="select" name="ruleSport" defaultValue={auto?.kind === "workout" ? (auto.sport ?? "") : ""}>
              <option value="">N&apos;importe lequel</option>
              {sports.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Au moins (min)</span>
            <input
              className="input mono"
              name="ruleMinutes"
              type="number"
              min={0}
              max={600}
              defaultValue={auto?.kind === "workout" ? auto.minMinutes : 0}
            />
          </label>
        </div>
      )}
      {rule === "sleep" && (
        <label className="field" style={{ maxWidth: 220 }}>
          <span>Nuit d&apos;au moins (h)</span>
          <input className="input mono" name="ruleHours" inputMode="decimal" defaultValue={auto?.kind === "sleep" ? auto.minHours : 7} />
        </label>
      )}
      {rule === "steps" && (
        <label className="field" style={{ maxWidth: 220 }}>
          <span>Au moins (pas)</span>
          <input
            className="input mono"
            name="ruleSteps"
            type="number"
            min={100}
            max={100000}
            defaultValue={auto?.kind === "steps" ? auto.min : 8000}
          />
        </label>
      )}
      {rule === "mindful" && (
        <label className="field" style={{ maxWidth: 220 }}>
          <span>Au moins (min)</span>
          <input
            className="input mono"
            name="ruleMindful"
            type="number"
            min={1}
            max={240}
            required
            defaultValue={auto?.kind === "mindful" ? auto.minMinutes : ""}
          />
        </label>
      )}
    </div>
  );
}

function habitBody(data: FormData) {
  const frequency = String(data.get("frequency") ?? "daily");
  const rule = String(data.get("rule") ?? "");
  const decimal = (name: string) => Number(String(data.get(name) ?? "").replace(",", "."));
  const autoRule =
    rule === "workout"
      ? { kind: "workout", sport: String(data.get("ruleSport") ?? "") || null, minMinutes: Number(data.get("ruleMinutes") ?? 0) }
      : rule === "sleep"
        ? { kind: "sleep", minHours: decimal("ruleHours") }
        : rule === "steps"
          ? { kind: "steps", min: Number(data.get("ruleSteps") ?? 0) }
          : rule === "mindful"
            ? { kind: "mindful", minMinutes: Number(data.get("ruleMindful") ?? 0) }
            : null;
  const kind = String(data.get("measure") ?? "");
  const measure =
    kind === "pages"
      ? { kind, target: Number(data.get("measureTarget")) }
      : kind === "minutes"
        ? { kind, target: Number(data.get("measureTarget")), source: String(data.get("measureSource") ?? "saisie") }
        : kind === "bedtime"
          ? { kind, target: String(data.get("measureTime") ?? "") }
          : null;
  return {
    name: String(data.get("name") ?? ""),
    frequency,
    weekdays: [1, 2, 3, 4, 5, 6, 7].filter((d) => data.get(`jour-${d}`) === "on"),
    timesPerWeek: frequency === "weekly" ? Number(data.get("timesPerWeek") ?? 1) : null,
    autoRule,
    plannedWeekdays: [1, 2, 3, 4, 5, 6, 7].filter((d) => data.get(`prevu-${d}`) === "on"),
    measure,
  };
}

export function HabitForm({ sports }: { sports: Option[] }) {
  const { busy, error, notice, run } = useAction();
  // Fréquence et règle sont un état React que `form.reset()` ne touche pas : les champs sont recréés après un ajout.
  const [round, setRound] = useState(0);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(() => api("/api/journal/habitudes", { body: habitBody(data) }), "Habitude ajoutée.");
        if (ok) {
          form.reset();
          setRound((r) => r + 1);
        }
      })}
    >
      <HabitFields key={round} sports={sports} />
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter l&apos;habitude
        </button>
      </div>
    </form>
  );
}

export function HabitEditor({ habit, sports, first, last }: { habit: HabitRow; sports: Option[]; first: boolean; last: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div className="cluster">
        <button
          type="button"
          className="btn small"
          disabled={busy || first}
          onClick={() => void run(() => api(`/api/journal/habitudes/${habit.id}/deplacer`, { body: { direction: "up" } }))}
        >
          Monter<span className="sr"> {habit.name}</span>
        </button>
        <button
          type="button"
          className="btn small"
          disabled={busy || last}
          onClick={() => void run(() => api(`/api/journal/habitudes/${habit.id}/deplacer`, { body: { direction: "down" } }))}
        >
          Descendre<span className="sr"> {habit.name}</span>
        </button>
      </div>
      <details>
        <summary className="tiny">Modifier {habit.name}</summary>
        <form
          className="stack"
          style={{ marginTop: 8 }}
          onSubmit={submitHandler(async (data) => {
            if (data.get("intent") === "arreter") {
              if (!window.confirm(`Arrêter « ${habit.name} » ? Ses coches restent dans l'historique.`)) return;
              await run(() => api(`/api/journal/habitudes/${habit.id}`, { method: "DELETE" }));
              return;
            }
            await run(() => api(`/api/journal/habitudes/${habit.id}`, { method: "PUT", body: habitBody(data) }), "Habitude enregistrée.");
          })}
        >
          <HabitFields habit={habit} sports={sports} />
          <div className="cluster">
            <button type="submit" name="intent" value="enregistrer" className="btn small primary" disabled={busy}>
              Enregistrer
            </button>
            <button type="submit" name="intent" value="arreter" className="btn small danger" disabled={busy}>
              Arrêter cette habitude
            </button>
          </div>
        </form>
      </details>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
