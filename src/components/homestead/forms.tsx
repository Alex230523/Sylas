"use client";

import { useRouter } from "next/navigation";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Homestead (lot 7) : espaces, éléments, plantes, annonces de terrain et
 * critères. Les libellés viennent du serveur (src/domains/homestead/format.ts).
 */
export type Option = { id: string; label: string };

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;
const amount = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};
const ints = (values: FormDataEntryValue[]) => values.map((v) => Number(v)).filter((n) => Number.isInteger(n));
const strings = (values: FormDataEntryValue[]) => values.map((v) => String(v));

function Checkboxes({ legend, name, options, checked }: { legend: string; name: string; options: Option[]; checked: string[] }) {
  return (
    <fieldset className="field" style={{ gridColumn: "1 / -1" }}>
      <legend>{legend}</legend>
      <div className="cluster">
        {options.map((o) => (
          <label key={o.id} className="toggle">
            <input type="checkbox" name={name} value={o.id} defaultChecked={checked.includes(o.id)} /> {o.label}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

function Select({
  label,
  name,
  options,
  value,
  empty,
}: {
  label: string;
  name: string;
  options: Option[];
  value?: string | null;
  empty?: string;
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select className="select" name={name} defaultValue={value ?? ""}>
        {empty !== undefined && <option value="">{empty}</option>}
        {options.map((o) => (
          <option key={o.id} value={o.id}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

// ── Espaces ──────────────────────────────────────────────────────────────

export type SpaceEdit = {
  id: string;
  name: string;
  notes: string | null;
  zones: string[];
  status: string;
  priority: string;
  phase: number;
  budget: number | null;
};

export type SpaceChoices = { zones: Option[]; statuses: Option[]; priorities: Option[] };

export function SpaceForm({ space, choices }: { space?: SpaceEdit; choices: SpaceChoices }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: text(data.get("name")),
          notes: optional(data.get("notes")),
          zones: strings(data.getAll("zones")),
          status: text(data.get("status")),
          priority: text(data.get("priority")),
          phase: Number(text(data.get("phase")) || 1),
          budget: amount(data.get("budget")),
        };
        if (space) {
          await run(() => api(`/api/homestead/espaces/${space.id}`, { method: "PATCH", body }), "Espace enregistré.");
          return;
        }
        await run(async () => {
          const { id } = await api<{ id: string }>("/api/homestead/espaces", { body });
          form.reset();
          router.push(`/homestead/espaces/${id}`);
        });
      })}
    >
      <label className="field">
        <span>Espace</span>
        <input className="input" name="name" required maxLength={200} defaultValue={space?.name} placeholder="Poulailler" />
      </label>
      <Select label="État" name="status" options={choices.statuses} value={space?.status ?? "idea"} />
      <Select label="Priorité" name="priority" options={choices.priorities} value={space?.priority ?? "medium"} />
      <label className="field">
        <span>Phase</span>
        <input className="input" name="phase" type="number" min={1} max={9} defaultValue={space?.phase ?? 1} />
      </label>
      <label className="field">
        <span>Budget en euros (facultatif)</span>
        <input className="input" name="budget" inputMode="decimal" defaultValue={space?.budget ?? ""} />
      </label>
      <Checkboxes legend="Zones et systèmes" name="zones" options={choices.zones} checked={space?.zones ?? []} />
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Notes (facultatif)</span>
        <textarea className="input" name="notes" rows={3} maxLength={5000} defaultValue={space?.notes ?? ""} />
      </label>
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {space ? "Enregistrer l'espace" : "Ajouter l'espace"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

// ── Éléments ─────────────────────────────────────────────────────────────

export type ElementEdit = {
  id: string;
  name: string;
  notes: string | null;
  status: string;
  cost: number | null;
  url: string | null;
  spaceIds: string[];
};

export function ElementForm({
  element,
  spaces,
  statuses,
  defaultSpaceId,
}: {
  element?: ElementEdit;
  spaces: Option[];
  statuses: Option[];
  defaultSpaceId?: string;
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: text(data.get("name")),
          notes: optional(data.get("notes")),
          status: text(data.get("status")),
          cost: amount(data.get("cost")),
          url: optional(data.get("url")),
          spaceIds: strings(data.getAll("spaceIds")),
        };
        const ok = element
          ? await run(() => api(`/api/homestead/elements/${element.id}`, { method: "PATCH", body }), "Élément enregistré.")
          : await run(() => api("/api/homestead/elements", { body }), "Élément ajouté.");
        if (ok && !element) form.reset();
      })}
    >
      <label className="field">
        <span>Élément</span>
        <input className="input" name="name" required maxLength={200} defaultValue={element?.name} placeholder="Citerne de 10 000 L" />
      </label>
      <Select label="État" name="status" options={statuses} value={element?.status ?? "idea"} />
      <label className="field">
        <span>Coût estimé en euros (facultatif)</span>
        <input className="input" name="cost" inputMode="decimal" defaultValue={element?.cost ?? ""} />
      </label>
      <label className="field">
        <span>Adresse web (facultatif)</span>
        <input className="input mono" name="url" type="url" maxLength={1000} defaultValue={element?.url ?? ""} />
      </label>
      {spaces.length > 0 && (
        <Checkboxes
          legend="Espaces"
          name="spaceIds"
          options={spaces}
          checked={element?.spaceIds ?? (defaultSpaceId ? [defaultSpaceId] : [])}
        />
      )}
      <div>
        <button type="submit" className="btn" disabled={busy}>
          {element ? "Enregistrer l'élément" : "Ajouter l'élément"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

// ── Plantes ──────────────────────────────────────────────────────────────

export type PlantEdit = {
  id: string;
  name: string;
  notes: string | null;
  cycle: string | null;
  difficulty: string | null;
  status: string;
  sowMonths: number[];
  plantMonths: number[];
  harvestMonths: number[];
  exposure: string[];
  uses: string[];
  spaceId: string | null;
};

export type PlantChoices = {
  cycles: Option[];
  difficulties: Option[];
  statuses: Option[];
  exposures: Option[];
  uses: Option[];
  spaces: Option[];
};

const MONTH_OPTIONS: Option[] = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."].map(
  (label, i) => ({
    id: String(i + 1),
    label,
  }),
);

export function PlantForm({ plant, choices }: { plant?: PlantEdit; choices: PlantChoices }) {
  const { busy, error, notice, run } = useAction();
  const months = (values: number[] | undefined) => (values ?? []).map(String);
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: text(data.get("name")),
          notes: optional(data.get("notes")),
          cycle: optional(data.get("cycle")),
          difficulty: optional(data.get("difficulty")),
          status: text(data.get("status")),
          sowMonths: ints(data.getAll("sowMonths")),
          plantMonths: ints(data.getAll("plantMonths")),
          harvestMonths: ints(data.getAll("harvestMonths")),
          exposure: strings(data.getAll("exposure")),
          uses: strings(data.getAll("uses")),
          spaceId: optional(data.get("spaceId")),
        };
        const ok = plant
          ? await run(() => api(`/api/homestead/plantes/${plant.id}`, { method: "PATCH", body }), "Plante enregistrée.")
          : await run(() => api("/api/homestead/plantes", { body }), "Plante ajoutée.");
        if (ok && !plant) form.reset();
      })}
    >
      <label className="field">
        <span>Plante</span>
        <input className="input" name="name" required maxLength={200} defaultValue={plant?.name} placeholder="Tomate cerise" />
      </label>
      <Select label="État" name="status" options={choices.statuses} value={plant?.status ?? "idea"} />
      <Select label="Cycle" name="cycle" options={choices.cycles} value={plant?.cycle} empty="—" />
      <Select label="Difficulté" name="difficulty" options={choices.difficulties} value={plant?.difficulty} empty="—" />
      {choices.spaces.length > 0 && <Select label="Espace" name="spaceId" options={choices.spaces} value={plant?.spaceId} empty="—" />}
      <Checkboxes legend="Semis" name="sowMonths" options={MONTH_OPTIONS} checked={months(plant?.sowMonths)} />
      <Checkboxes legend="Plantation" name="plantMonths" options={MONTH_OPTIONS} checked={months(plant?.plantMonths)} />
      <Checkboxes legend="Récolte" name="harvestMonths" options={MONTH_OPTIONS} checked={months(plant?.harvestMonths)} />
      <Checkboxes legend="Exposition" name="exposure" options={choices.exposures} checked={plant?.exposure ?? []} />
      <Checkboxes legend="Usages" name="uses" options={choices.uses} checked={plant?.uses ?? []} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          {plant ? "Enregistrer la plante" : "Ajouter la plante"}
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

// ── Terrains ─────────────────────────────────────────────────────────────

export function CriteriaForm({ maxPrice, minSurface, senders }: { maxPrice: number | null; minSurface: number | null; senders: string[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data) => {
        const surface = amount(data.get("minSurface"));
        await run(
          () =>
            api("/api/homestead/criteres", {
              method: "PUT",
              body: {
                maxPrice: amount(data.get("maxPrice")),
                minSurface: surface === null ? null : Math.round(surface),
                alertSenders: text(data.get("senders"))
                  .split(/[\s,;]+/)
                  .map((s) => s.trim().toLowerCase())
                  .filter(Boolean),
              },
            }),
          "Critères enregistrés.",
        );
      })}
    >
      <label className="field">
        <span>Prix maximum en euros</span>
        <input className="input" name="maxPrice" inputMode="decimal" defaultValue={maxPrice ?? ""} />
      </label>
      <label className="field">
        <span>Surface minimum en m²</span>
        <input className="input" name="minSurface" inputMode="numeric" defaultValue={minSurface ?? ""} />
      </label>
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Sites dont les alertes sont lues (un domaine par ligne)</span>
        <textarea className="input mono" name="senders" rows={3} defaultValue={senders.join("\n")} />
      </label>
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer les critères
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function ListingForm() {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const surface = amount(data.get("surfaceM2"));
        const ok = await run(
          () =>
            api("/api/homestead/terrains", {
              body: {
                url: optional(data.get("url")),
                locality: optional(data.get("locality")),
                price: amount(data.get("price")),
                surfaceM2: surface === null ? null : Math.round(surface),
                notes: optional(data.get("notes")),
              },
            }),
          "Annonce ajoutée.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Adresse de l&apos;annonce (facultatif)</span>
        <input className="input mono" name="url" type="url" maxLength={1000} />
      </label>
      <label className="field">
        <span>Commune</span>
        <input className="input" name="locality" maxLength={160} />
      </label>
      <label className="field">
        <span>Prix en euros</span>
        <input className="input" name="price" inputMode="decimal" />
      </label>
      <label className="field">
        <span>Surface en m²</span>
        <input className="input" name="surfaceM2" inputMode="numeric" />
      </label>
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter l&apos;annonce
        </button>
      </div>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

const RATINGS: Option[] = [1, 2, 3, 4, 5].map((n) => ({ id: String(n), label: `${n} / 5` }));

export function ListingRating({
  id,
  title,
  status,
  statuses,
  isolation,
  access,
  climate,
  place,
}: {
  id: string;
  title: string;
  status: string;
  statuses: Option[];
  isolation: number | null;
  access: number | null;
  climate: number | null;
  /** Lot 11 : pays, type de lieu, distance et risques (repris de Notion « Recherche d'endroit »). */
  place?: {
    country: string | null;
    settlement: string | null;
    distance: string | null;
    resilientTo: string[];
    settlements: Option[];
    risks: Option[];
  };
}) {
  const { busy, error, notice, run } = useAction();
  const rating = (value: FormDataEntryValue | null) => (text(value) ? Number(text(value)) : null);
  return (
    <form
      className="cluster"
      aria-label={`Trier l'annonce « ${title} »`}
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api(`/api/homestead/terrains/${id}`, {
              method: "PATCH",
              body: {
                status: text(data.get("status")),
                isolation: rating(data.get("isolation")),
                access: rating(data.get("access")),
                climate: rating(data.get("climate")),
                ...(place
                  ? {
                      country: optional(data.get("country")),
                      settlement: optional(data.get("settlement")),
                      distance: optional(data.get("distance")),
                      resilientTo: strings(data.getAll("resilientTo")),
                    }
                  : {}),
              },
            }),
          "Annonce enregistrée.",
        );
      })}
    >
      <Select label="État" name="status" options={statuses} value={status} />
      <Select label="Isolement" name="isolation" options={RATINGS} value={isolation === null ? "" : String(isolation)} empty="—" />
      <Select label="Accès" name="access" options={RATINGS} value={access === null ? "" : String(access)} empty="—" />
      <Select
        label="Climat (5 = peu de risques)"
        name="climate"
        options={RATINGS}
        value={climate === null ? "" : String(climate)}
        empty="—"
      />
      {place && (
        <details style={{ flexBasis: "100%" }}>
          <summary className="tiny">
            Le lieu<span className="sr"> : {title}</span>
          </summary>
          <div className="form-grid" style={{ marginTop: 8 }}>
            <label className="field">
              <span>Pays</span>
              <input className="input" name="country" defaultValue={place.country ?? ""} maxLength={80} />
            </label>
            <Select label="Type de lieu" name="settlement" options={place.settlements} value={place.settlement} empty="—" />
            <label className="field">
              <span>Distance de Bruxelles et transport</span>
              <input className="input" name="distance" defaultValue={place.distance ?? ""} maxLength={200} />
            </label>
            <Checkboxes legend="Résiste à" name="resilientTo" options={place.risks} checked={place.resilientTo} />
          </div>
        </details>
      )}
      <button type="submit" className="btn small" disabled={busy}>
        Enregistrer<span className="sr"> : {title}</span>
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

// ── Commun ───────────────────────────────────────────────────────────────

export function RemoveButton({ path, label, confirm, then }: { path: string; label: string; confirm: string; then?: string }) {
  const router = useRouter();
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() =>
          window.confirm(confirm) &&
          void run(async () => {
            await api(path, { method: "DELETE" });
            if (then) router.push(then);
          })
        }
      >
        {label}
      </button>
      <Feedback error={error} />
    </>
  );
}

export function SpendingLink({
  spaceId,
  transactionId,
  linked,
  label,
}: {
  spaceId: string;
  transactionId: string;
  linked: boolean;
  label: string;
}) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(() =>
            linked
              ? api(`/api/homestead/espaces/${spaceId}/depenses/${transactionId}`, { method: "DELETE" })
              : api(`/api/homestead/espaces/${spaceId}/depenses`, { body: { transactionId } }),
          )
        }
      >
        {linked ? "Délier" : "Relier"}
        <span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}
