"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import type { CountryOption } from "./trip-forms";

/**
 * Hall of Fame (lot 6) : billets, trophées d'Alex, objectifs de l'année,
 * bucket list et texte du cadre de l'année.
 */
type Option = { id: string; label: string };

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;
const amount = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};

// ── Billets ────────────────────────────────────────────────────────────

export type TicketEdit = {
  id: string;
  title: string;
  category: string;
  venue: string | null;
  city: string | null;
  countryCode: string | null;
  startsOn: string;
  startsTime: string | null;
  endsOn: string | null;
  endsTime: string | null;
  price: number | null;
  tripId: string | null;
  notes: string | null;
};

function TicketFields({
  ticket,
  categories,
  countries,
  trips,
}: {
  ticket?: TicketEdit;
  categories: Option[];
  countries: CountryOption[];
  trips: Option[];
}) {
  return (
    <div className="form-grid">
      <label className="field">
        <span>Billet</span>
        <input className="input" name="title" required maxLength={200} defaultValue={ticket?.title} placeholder="Concert au Cirque Royal" />
      </label>
      <label className="field">
        <span>Sorte</span>
        <select className="select" name="category" defaultValue={ticket?.category ?? "concert"}>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Jour</span>
        <input className="input mono" type="date" name="startsOn" required defaultValue={ticket?.startsOn} />
      </label>
      <label className="field">
        <span>Heure (facultatif)</span>
        <input className="input mono" type="time" name="startsTime" defaultValue={ticket?.startsTime ?? ""} />
      </label>
      <label className="field">
        <span>Fin (facultatif)</span>
        <input className="input mono" type="date" name="endsOn" defaultValue={ticket?.endsOn ?? ""} />
      </label>
      <label className="field">
        <span>Salle, gare, hôtel</span>
        <input className="input" name="venue" maxLength={200} defaultValue={ticket?.venue ?? ""} />
      </label>
      <label className="field">
        <span>Ville</span>
        <input className="input" name="city" maxLength={160} defaultValue={ticket?.city ?? ""} />
      </label>
      <label className="field">
        <span>Pays</span>
        <select className="select" name="countryCode" defaultValue={ticket?.countryCode ?? ""}>
          <option value="">—</option>
          {countries.map((c) => (
            <option key={c.code} value={c.code}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Prix en euros (facultatif)</span>
        <input
          className="input mono"
          name="price"
          inputMode="decimal"
          defaultValue={ticket?.price === null || ticket?.price === undefined ? "" : String(ticket.price).replace(".", ",")}
        />
      </label>
      <label className="field">
        <span>Voyage</span>
        <select className="select" name="tripId" defaultValue={ticket?.tripId ?? ""}>
          <option value="">{ticket ? "Aucun" : "Celui de ces dates, s'il y en a un"}</option>
          {trips.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Note (facultatif)</span>
        <input className="input" name="notes" maxLength={2000} defaultValue={ticket?.notes ?? ""} />
      </label>
    </div>
  );
}

function ticketBody(data: FormData) {
  return {
    title: text(data.get("title")),
    category: text(data.get("category")),
    startsOn: text(data.get("startsOn")),
    startsTime: optional(data.get("startsTime")),
    endsOn: optional(data.get("endsOn")),
    venue: optional(data.get("venue")),
    city: optional(data.get("city")),
    countryCode: optional(data.get("countryCode")),
    price: amount(data.get("price")),
    tripId: optional(data.get("tripId")),
    notes: optional(data.get("notes")),
  };
}

export function TicketForm({ categories, countries, trips }: { categories: Option[]; countries: CountryOption[]; trips: Option[] }) {
  const { busy, error, notice, run } = useAction();
  const [round, setRound] = useState(0);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        if (await run(() => api("/api/hall-of-fame/billets", { body: ticketBody(data) }), "Billet rangé.")) {
          form.reset();
          setRound((r) => r + 1);
        }
      })}
    >
      <div key={round}>
        <TicketFields categories={categories} countries={countries} trips={trips} />
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Ranger le billet
        </button>
      </div>
    </form>
  );
}

export function TicketActions({
  ticket,
  categories,
  countries,
  trips,
}: {
  ticket: TicketEdit;
  categories: Option[];
  countries: CountryOption[];
  trips: Option[];
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <details>
      <summary className="btn small">
        Modifier<span className="sr"> « {ticket.title} »</span>
      </summary>
      <form
        className="stack"
        style={{ marginTop: 8 }}
        onSubmit={submitHandler(async (data) => {
          const body = ticketBody(data);
          await run(() => api(`/api/hall-of-fame/billets/${ticket.id}`, { method: "PATCH", body }), "Billet enregistré.");
        })}
      >
        <TicketFields ticket={ticket} categories={categories} countries={countries} trips={trips} />
        <Feedback error={error} notice={notice} />
        <div className="cluster">
          <button type="submit" className="btn small primary" disabled={busy}>
            Enregistrer
          </button>
          <button
            type="button"
            className="btn small danger"
            disabled={busy}
            onClick={() =>
              window.confirm(`Retirer le billet « ${ticket.title} » ? L'événement de l'agenda reste.`) &&
              void run(() => api(`/api/hall-of-fame/billets/${ticket.id}`, { method: "DELETE" }))
            }
          >
            Retirer le billet
          </button>
        </div>
      </form>
    </details>
  );
}

// ── Trophées ───────────────────────────────────────────────────────────

export function TrophyForm({ categories, today }: { categories: Option[]; today: string }) {
  const { busy, error, notice, run } = useAction();
  const [round, setRound] = useState(0);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          title: text(data.get("title")),
          category: text(data.get("category")) || "vie",
          earnedOn: text(data.get("earnedOn")),
          description: optional(data.get("description")),
        };
        if (await run(() => api("/api/hall-of-fame/trophees", { body }), "Trophée ajouté.")) {
          form.reset();
          setRound((r) => r + 1);
        }
      })}
    >
      <div key={round} className="form-grid">
        <label className="field">
          <span>Trophée</span>
          <input className="input" name="title" required maxLength={200} placeholder="Permis de conduire" />
        </label>
        <label className="field">
          <span>Sorte</span>
          <select className="select" name="category" defaultValue="vie">
            {categories.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Jour</span>
          <input className="input mono" type="date" name="earnedOn" required defaultValue={today} max={today} />
        </label>
        <label className="field">
          <span>Mot (facultatif)</span>
          <input className="input" name="description" maxLength={500} />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter le trophée
        </button>
      </div>
    </form>
  );
}

export function TrophyRemove({ id, title }: { id: string; title: string }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          window.confirm(`Retirer le trophée « ${title} » ? Un trophée automatique retiré ne revient pas.`) &&
          void run(() => api(`/api/hall-of-fame/trophees/${id}`, { method: "DELETE" }))
        }
      >
        Retirer<span className="sr"> « {title} »</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

// ── Objectifs de l'année ───────────────────────────────────────────────

export function LifeGoalForm({ metrics, categories, year }: { metrics: Option[]; categories: Option[]; year: number }) {
  const { busy, error, notice, run } = useAction();
  const [metric, setMetric] = useState("new_countries");
  const [round, setRound] = useState(0);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          title: text(data.get("title")),
          year: Number(data.get("year")),
          metric,
          ticketCategory: metric === "tickets" ? optional(data.get("ticketCategory")) : null,
          target: amount(data.get("target")),
        };
        if (await run(() => api("/api/hall-of-fame/objectifs", { body }), "Objectif ajouté.")) {
          form.reset();
          setMetric("new_countries");
          setRound((r) => r + 1);
        }
      })}
    >
      <div key={round} className="form-grid">
        <label className="field">
          <span>Objectif</span>
          <input className="input" name="title" required maxLength={200} placeholder="Découvrir 3 nouveaux pays" />
        </label>
        <label className="field">
          <span>Année</span>
          <input className="input mono" name="year" type="number" min={2000} max={2100} required defaultValue={year} />
        </label>
        <label className="field">
          <span>Mesure</span>
          <select className="select" name="metric" value={metric} onChange={(e) => setMetric(e.target.value)}>
            {metrics.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label}
              </option>
            ))}
          </select>
        </label>
        {metric === "tickets" && (
          <label className="field">
            <span>Sorte de billet</span>
            <select className="select" name="ticketCategory" defaultValue="concert">
              <option value="">Tous les billets</option>
              {categories.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="field">
          <span>Cible</span>
          <input className="input mono" name="target" inputMode="decimal" required placeholder="3" />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter l&apos;objectif
        </button>
      </div>
    </form>
  );
}

export function LifeGoalActions({
  id,
  title,
  status,
  manual,
  manualValue,
}: {
  id: string;
  title: string;
  status: "active" | "achieved" | "abandoned";
  manual: boolean;
  manualValue: number;
}) {
  const { busy, error, run } = useAction();
  const patch = (body: Record<string, unknown>) => run(() => api(`/api/hall-of-fame/objectifs/${id}`, { method: "PATCH", body }));
  return (
    <div className="cluster">
      {manual && status === "active" && (
        <form
          className="cluster"
          onSubmit={submitHandler(async (data) => {
            await patch({ manualValue: amount(data.get("manualValue")) ?? 0 });
          })}
        >
          <label className="field" style={{ maxWidth: 140 }}>
            <span className="sr">Valeur de « {title} »</span>
            <input className="input mono" name="manualValue" inputMode="decimal" defaultValue={String(manualValue).replace(".", ",")} />
          </label>
          <button type="submit" className="btn small" disabled={busy}>
            Noter<span className="sr"> la valeur de « {title} »</span>
          </button>
        </form>
      )}
      {status === "active" && (
        <button type="button" className="btn small" disabled={busy} onClick={() => void patch({ status: "abandoned" })}>
          Abandonner<span className="sr"> « {title} »</span>
        </button>
      )}
      {status === "abandoned" && (
        <button type="button" className="btn small" disabled={busy} onClick={() => void patch({ status: "active" })}>
          Reprendre<span className="sr"> « {title} »</span>
        </button>
      )}
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() =>
          window.confirm(`Retirer l'objectif « ${title} » ?`) &&
          void run(() => api(`/api/hall-of-fame/objectifs/${id}`, { method: "DELETE" }))
        }
      >
        Retirer<span className="sr"> « {title} »</span>
      </button>
      <Feedback error={error} />
    </div>
  );
}

// ── Bucket list ────────────────────────────────────────────────────────

export function BucketForm() {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="cluster"
      onSubmit={submitHandler(async (data, form) => {
        if (await run(() => api("/api/hall-of-fame/bucket-list", { body: { title: text(data.get("title")) } }), "Ligne ajoutée."))
          form.reset();
      })}
    >
      <label className="field" style={{ flex: "1 1 280px" }}>
        <span>Nouvelle ligne</span>
        <input className="input" name="title" required maxLength={300} placeholder="Voir une aurore boréale" />
      </label>
      <button type="submit" className="btn primary" disabled={busy}>
        Ajouter
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function BucketLine({ id, title, done }: { id: string; title: string; done: boolean }) {
  const { busy, error, run } = useAction();
  // La coche suit le clic tout de suite (la ligne change de liste au rafraîchissement) ; un refus du serveur la remet.
  const [checked, setChecked] = useState(done);
  return (
    <span className="cluster">
      <label className="toggle">
        <input
          type="checkbox"
          checked={checked}
          disabled={busy}
          onChange={(e) => {
            const next = e.target.checked;
            setChecked(next);
            void run(() => api(`/api/hall-of-fame/bucket-list/${id}`, { method: "PATCH", body: { done: next } })).then((ok) => {
              if (!ok) setChecked(!next);
            });
          }}
        />
        <span>{checked ? <s>{title}</s> : title}</span>
      </label>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          window.confirm(`Retirer « ${title} » de la bucket list ?`) &&
          void run(() => api(`/api/hall-of-fame/bucket-list/${id}`, { method: "DELETE" }))
        }
      >
        Retirer<span className="sr"> « {title} »</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}

// ── Récap de l'année ───────────────────────────────────────────────────

export function RecapButton({ year, label }: { year: number; label: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <div>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() => void run(() => api("/api/hall-of-fame/recap", { body: { year } }), "Récap calculé.")}
        >
          {label}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

export function FrameEditor({ year, text: initial }: { year: number; text: string | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        await run(
          () => api(`/api/hall-of-fame/recap/${year}`, { method: "PUT", body: { frameText: text(data.get("frameText")) || null } }),
          "Texte du cadre enregistré.",
        );
      })}
    >
      <label className="field">
        <span>Texte à graver (une ligne par fait, 400 caractères au plus)</span>
        <textarea className="input mono" name="frameText" rows={8} maxLength={400} defaultValue={initial ?? ""} />
      </label>
      <p className="tiny soft">Vide : SYLAS remet son propre texte. Ton texte n&apos;est jamais remplacé par un nouveau calcul.</p>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer le texte
        </button>
      </div>
    </form>
  );
}
