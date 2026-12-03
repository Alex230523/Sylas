"use client";

import { useEffect, useState } from "react";
import { UNIT_IDS, UNITS, WEEKDAY_LABELS, type TreatmentKind, type Unit } from "@/domains/health/format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Formulaires de la zone santé (connexion récente) : traitements, problèmes
 * de santé, vaccins, rendez-vous, soignants. Rien de ce qui est saisi ici ne
 * sort de SYLAS, sauf le titre NEUTRE qu'Alex donne à un rendez-vous pour
 * l'agenda.
 */
type Option = { id: string; label: string };

export type TreatmentFormData = {
  id?: string;
  kind: TreatmentKind;
  name: string;
  details: string | null;
  discreet: boolean;
  unit: Unit;
  dose: number;
  times: string[];
  weekdays: number[];
  startsOn: string;
  endsOn: string | null;
  stock: number | null;
  lowStockThreshold: number | null;
  active: boolean;
};

const numberOrNull = (value: FormDataEntryValue | null) => (value === null || String(value).trim() === "" ? null : Number(value));

export function TreatmentForm({ treatment, today }: { treatment?: TreatmentFormData; today: string }) {
  const { busy, error, notice, run } = useAction();
  const [kind, setKind] = useState<TreatmentKind>(treatment?.kind ?? "supplement");
  const [discreet, setDiscreet] = useState(treatment?.discreet ?? false);
  const [touched, setTouched] = useState(Boolean(treatment));
  const [times, setTimes] = useState<string[]>(treatment?.times ?? ["08:00"]);
  const editing = Boolean(treatment?.id);
  const prefix = treatment?.id ?? "nouveau";
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          kind,
          name: String(data.get("name") ?? ""),
          details: String(data.get("details") ?? "") || null,
          discreet,
          unit: String(data.get("unit")),
          dose: Number(data.get("dose")),
          times: times.filter(Boolean),
          weekdays: WEEKDAY_LABELS.map((_, i) => i).filter((i) => data.get(`weekday-${i}`) === "on"),
          startsOn: String(data.get("startsOn")),
          endsOn: String(data.get("endsOn") ?? "") || null,
          stock: numberOrNull(data.get("stock")),
          lowStockThreshold: numberOrNull(data.get("lowStockThreshold")),
          ...(editing ? { active: data.get("active") === "on" } : {}),
        };
        const ok = await run(
          () =>
            editing ? api(`/api/medical/treatments/${treatment!.id}`, { method: "PATCH", body }) : api("/api/medical/treatments", { body }),
          editing ? "Traitement enregistré." : "Traitement ajouté.",
        );
        if (ok && !editing) {
          form.reset();
          setTimes(["08:00"]);
        }
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Type</span>
          <select
            className="select"
            value={kind}
            onChange={(e) => {
              const next = e.target.value as TreatmentKind;
              setKind(next);
              if (!touched) setDiscreet(next === "medication");
            }}
          >
            <option value="supplement">Complément</option>
            <option value="medication">Médicament</option>
          </select>
        </label>
        <label className="field">
          <span>Nom</span>
          <input className="input" name="name" required maxLength={200} defaultValue={treatment?.name ?? ""} autoComplete="off" />
        </label>
        <label className="field">
          <span>Quantité par prise</span>
          <input
            className="input"
            name="dose"
            type="number"
            step="0.25"
            min="0.25"
            max="1000"
            required
            defaultValue={treatment?.dose ?? 1}
          />
        </label>
        <label className="field">
          <span>Unité</span>
          <select className="select" name="unit" defaultValue={treatment?.unit ?? "comprime"}>
            {UNIT_IDS.map((u) => (
              <option key={u} value={u}>
                {UNITS[u][0]}
              </option>
            ))}
          </select>
        </label>
      </div>
      <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="lbl" style={{ marginBottom: 6 }}>
          Heures de prise (aucune = au besoin)
        </legend>
        <div className="cluster" style={{ alignItems: "flex-end" }}>
          {times.map((time, index) => (
            <span key={index} className="cluster">
              <label className="field">
                <span className="sr">Heure de prise {index + 1}</span>
                <input
                  className="input"
                  type="time"
                  value={time}
                  required
                  onChange={(e) => setTimes(times.map((t, i) => (i === index ? e.target.value : t)))}
                />
              </label>
              <button type="button" className="btn small danger" onClick={() => setTimes(times.filter((_, i) => i !== index))}>
                Retirer<span className="sr"> l&apos;heure {index + 1}</span>
              </button>
            </span>
          ))}
          {times.length < 8 && (
            <button type="button" className="btn small" onClick={() => setTimes([...times, "20:00"])}>
              Ajouter une heure
            </button>
          )}
        </div>
      </fieldset>
      <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0 }}>
        <legend className="lbl" style={{ marginBottom: 6 }}>
          Jours (aucun coché = tous les jours)
        </legend>
        {WEEKDAY_LABELS.map((label, i) => (
          <label key={label} className="toggle">
            <input type="checkbox" name={`weekday-${i}`} defaultChecked={treatment?.weekdays.includes(i) ?? false} /> {label}
          </label>
        ))}
      </fieldset>
      <div className="form-grid">
        <label className="field">
          <span>Début</span>
          <input className="input" type="date" name="startsOn" required defaultValue={treatment?.startsOn ?? today} />
        </label>
        <label className="field">
          <span>Fin (facultatif)</span>
          <input className="input" type="date" name="endsOn" defaultValue={treatment?.endsOn ?? ""} />
        </label>
        <label className="field">
          <span>Stock (dans l&apos;unité)</span>
          <input className="input" type="number" name="stock" min="0" step="0.25" defaultValue={treatment?.stock ?? ""} />
        </label>
        <label className="field">
          <span>Prévenir sous</span>
          <input
            className="input"
            type="number"
            name="lowStockThreshold"
            min="0"
            step="0.25"
            defaultValue={treatment?.lowStockThreshold ?? ""}
          />
        </label>
      </div>
      <label className="field">
        <span>Consignes (posologie, avec ou sans repas…)</span>
        <textarea
          className="textarea"
          name="details"
          rows={2}
          maxLength={2000}
          defaultValue={treatment?.details ?? ""}
          id={`details-${prefix}`}
        />
      </label>
      <label className="toggle">
        <input
          type="checkbox"
          checked={discreet}
          onChange={(e) => {
            setTouched(true);
            setDiscreet(e.target.checked);
          }}
        />{" "}
        Discret : le nom n&apos;apparaît jamais hors de la zone santé (tâches, liste de courses)
      </label>
      {editing && (
        <label className="toggle">
          <input type="checkbox" name="active" defaultChecked={treatment!.active} /> En cours (décocher pour arrêter les rappels)
        </label>
      )}
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {editing ? "Enregistrer" : "Ajouter le traitement"}
        </button>
      </div>
    </form>
  );
}

export function RestockForm({ id, unitLabel }: { id: string; unitLabel: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="cluster"
      style={{ alignItems: "flex-end" }}
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () => api(`/api/medical/treatments/${id}/restock`, { body: { quantity: Number(data.get("quantity")) } }),
          "Stock mis à jour.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>J&apos;ai racheté ({unitLabel})</span>
        <input className="input" type="number" name="quantity" min="0.25" step="0.25" required />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Ajouter au stock
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Bouton « Retirer » d'un élément du dossier (traitement, problème, vaccin, rendez-vous, soignant). */
export function DeleteRecordButton({ url, label }: { url: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => window.confirm(`Retirer ${label} du dossier ?`) && void run(() => api(url, { method: "DELETE" }))}
      >
        Retirer<span className="sr"> {label}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

export function ConditionForm({
  condition,
}: {
  condition?: {
    id: string;
    title: string;
    notes: string | null;
    status: "active" | "resolved";
    startedOn: string | null;
    endedOn: string | null;
  };
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          title: String(data.get("title") ?? ""),
          notes: String(data.get("notes") ?? "") || null,
          status: String(data.get("status")),
          startedOn: String(data.get("startedOn") ?? "") || null,
          endedOn: String(data.get("endedOn") ?? "") || null,
        };
        const ok = await run(
          () =>
            condition ? api(`/api/medical/conditions/${condition.id}`, { method: "PUT", body }) : api("/api/medical/conditions", { body }),
          "Enregistré.",
        );
        if (ok && !condition) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Problème de santé</span>
          <input className="input" name="title" required maxLength={200} defaultValue={condition?.title ?? ""} />
        </label>
        <label className="field">
          <span>État</span>
          <select className="select" name="status" defaultValue={condition?.status ?? "active"}>
            <option value="active">En cours</option>
            <option value="resolved">Résolu</option>
          </select>
        </label>
        <label className="field">
          <span>Depuis</span>
          <input className="input" type="date" name="startedOn" defaultValue={condition?.startedOn ?? ""} />
        </label>
        <label className="field">
          <span>Jusqu&apos;au</span>
          <input className="input" type="date" name="endedOn" defaultValue={condition?.endedOn ?? ""} />
        </label>
      </div>
      <label className="field">
        <span>Notes</span>
        <textarea className="textarea" name="notes" rows={2} maxLength={5000} defaultValue={condition?.notes ?? ""} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          {condition ? "Enregistrer" : "Ajouter"}
        </button>
      </div>
    </form>
  );
}

export function VaccineForm({
  vaccine,
}: {
  vaccine?: { id: string; name: string; givenOn: string; nextDueOn: string | null; notes: string | null };
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: String(data.get("name") ?? ""),
          givenOn: String(data.get("givenOn")),
          nextDueOn: String(data.get("nextDueOn") ?? "") || null,
          notes: String(data.get("notes") ?? "") || null,
        };
        const ok = await run(
          () => (vaccine ? api(`/api/medical/vaccines/${vaccine.id}`, { method: "PUT", body }) : api("/api/medical/vaccines", { body })),
          "Enregistré.",
        );
        if (ok && !vaccine) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Vaccin</span>
          <input className="input" name="name" required maxLength={200} defaultValue={vaccine?.name ?? ""} />
        </label>
        <label className="field">
          <span>Fait le</span>
          <input className="input" type="date" name="givenOn" required defaultValue={vaccine?.givenOn ?? ""} />
        </label>
        <label className="field">
          <span>Rappel prévu le (facultatif)</span>
          <input className="input" type="date" name="nextDueOn" defaultValue={vaccine?.nextDueOn ?? ""} />
        </label>
      </div>
      <label className="field">
        <span>Notes (lot, lieu…)</span>
        <textarea className="textarea" name="notes" rows={2} maxLength={2000} defaultValue={vaccine?.notes ?? ""} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          {vaccine ? "Enregistrer" : "Ajouter"}
        </button>
      </div>
    </form>
  );
}

export function AppointmentForm({ practitioners, today }: { practitioners: Option[]; today: string }) {
  const { busy, error, notice, run } = useAction();
  const [inCalendar, setInCalendar] = useState(true);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          date: String(data.get("date")),
          time: String(data.get("time")),
          durationMinutes: Number(data.get("duration") || 30),
          practitionerId: String(data.get("practitionerId") ?? "") || null,
          reason: String(data.get("reason") ?? "") || null,
          notes: null,
          calendarTitle: inCalendar ? String(data.get("calendarTitle") ?? "").trim() || "Rendez-vous" : null,
        };
        const ok = await run(() => api("/api/medical/appointments", { body }), "Rendez-vous ajouté.");
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Date</span>
          <input className="input" type="date" name="date" required defaultValue={today} />
        </label>
        <label className="field">
          <span>Heure</span>
          <input className="input" type="time" name="time" required defaultValue="09:00" />
        </label>
        <label className="field">
          <span>Durée (minutes)</span>
          <input className="input" type="number" name="duration" min="5" max="600" step="5" defaultValue="30" />
        </label>
        <label className="field">
          <span>Soignant</span>
          <select className="select" name="practitionerId" defaultValue="">
            <option value="">—</option>
            {practitioners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label className="field">
        <span>Motif (reste chiffré dans SYLAS)</span>
        <input className="input" name="reason" maxLength={500} />
      </label>
      <label className="toggle">
        <input type="checkbox" checked={inCalendar} onChange={(e) => setInCalendar(e.target.checked)} /> Ajouter à Apple Calendar
      </label>
      {inCalendar && (
        <label className="field">
          <span>Titre dans l&apos;agenda (neutre, visible sur l&apos;iPhone)</span>
          <input className="input" name="calendarTitle" maxLength={120} placeholder="Rendez-vous" />
        </label>
      )}
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          Ajouter le rendez-vous
        </button>
      </div>
    </form>
  );
}

export function AppointmentNotesForm({ id, reason, notes }: { id: string; reason: string | null; notes: string | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api(`/api/medical/appointments/${id}`, {
              method: "PATCH",
              body: { reason: String(data.get("reason") ?? "") || null, notes: String(data.get("notes") ?? "") || null },
            }),
          "Enregistré.",
        );
      })}
    >
      <label className="field">
        <span>Motif</span>
        <input className="input" name="reason" maxLength={500} defaultValue={reason ?? ""} />
      </label>
      <label className="field">
        <span>Ce qui a été dit</span>
        <textarea className="textarea" name="notes" rows={3} maxLength={5000} defaultValue={notes ?? ""} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

type Result = { id: string; title: string };

export function PractitionerForm() {
  const { busy, error, notice, run } = useAction();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [chosen, setChosen] = useState<Result | null>(null);
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2 || chosen) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      fetch(`/api/search?q=${encodeURIComponent(q)}&kind=person`, { signal: controller.signal, cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((data: { results: Result[] }) => setResults(data.results.slice(0, 8)))
        .catch(() => {});
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, chosen]);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        if (!chosen) return;
        const ok = await run(
          () =>
            api("/api/medical/practitioners", { body: { personId: chosen.id, specialty: String(data.get("specialty") ?? "") || null } }),
          "Soignant ajouté.",
        );
        if (ok) {
          form.reset();
          setChosen(null);
          setQuery("");
        }
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Personne (dans les contacts)</span>
          <input
            className="input"
            value={chosen ? chosen.title : query}
            onChange={(e) => {
              setChosen(null);
              setQuery(e.target.value);
            }}
            placeholder="Rechercher un nom"
            autoComplete="off"
            required
          />
        </label>
        <label className="field">
          <span>Spécialité (chiffrée)</span>
          <input className="input" name="specialty" maxLength={120} placeholder="généraliste, kiné…" />
        </label>
      </div>
      {!chosen && results.length > 0 && query.trim().length >= 2 && (
        <ul className="list" aria-label="Personnes trouvées">
          {results.map((r) => (
            <li key={r.id} className="row">
              <span>{r.title}</span>
              <button type="button" className="btn small" onClick={() => setChosen(r)}>
                Choisir<span className="sr"> {r.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy || !chosen}>
          Ajouter le soignant
        </button>
      </div>
    </form>
  );
}
