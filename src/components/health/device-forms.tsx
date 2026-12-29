"use client";

import { DEVICE_CATEGORIES, DEVICE_PATHS, type DeviceCategory, type DevicePath } from "@/domains/health/device-format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

export type DeviceView = {
  id: string;
  alias: string;
  category: DeviceCategory;
  brand: string | null;
  model: string | null;
  path: DevicePath;
  origin: string | null;
  recurringCost: string | null;
  renewsOn: string | null;
  notes: string | null;
  authoritativeFor: string[];
  inventoryItemId: string | null;
};

const value = (data: FormData, key: string) => String(data.get(key) ?? "").trim() || null;

/**
 * Fiche d'un appareil de santé (lot B) : une note d'Alex. Elle ne branche rien ;
 * « Nom dans les mesures reçues » relie la fiche à ce que la source envoie déjà.
 */
export function DeviceForm({
  device,
  origins,
  kinds,
  objects,
}: {
  device?: DeviceView;
  origins: string[];
  /** Les mesures pour lesquelles un appareil peut faire foi (ADR 0065). */
  kinds: { kind: string; label: string }[];
  /** Les objets de l'inventaire auxquels la fiche peut être reliée. */
  objects: { id: string; label: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          alias: String(data.get("alias") ?? ""),
          category: String(data.get("category") ?? "other"),
          brand: value(data, "brand"),
          model: value(data, "model"),
          path: String(data.get("path") ?? "unverified"),
          origin: value(data, "origin"),
          recurringCost: value(data, "recurringCost"),
          renewsOn: value(data, "renewsOn"),
          notes: value(data, "notes"),
          authoritativeFor: data.getAll("authoritativeFor").map(String),
          inventoryItemId: value(data, "inventoryItemId"),
        };
        const ok = await run(
          () => (device ? api(`/api/medical/devices/${device.id}`, { method: "PUT", body }) : api("/api/medical/devices", { body })),
          device ? "Fiche enregistrée." : "Appareil noté.",
        );
        if (ok && !device) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Nom que tu lui donnes</span>
          <input className="input" name="alias" required maxLength={80} defaultValue={device?.alias ?? ""} />
        </label>
        <label className="field">
          <span>Sorte d&apos;appareil</span>
          <select className="select" name="category" defaultValue={device?.category ?? "scale"}>
            {Object.entries(DEVICE_CATEGORIES).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Marque</span>
          <input className="input" name="brand" maxLength={80} defaultValue={device?.brand ?? ""} />
        </label>
        <label className="field">
          <span>Modèle</span>
          <input className="input" name="model" maxLength={80} defaultValue={device?.model ?? ""} />
        </label>
        <label className="field">
          <span>Par où ses mesures arrivent</span>
          <select className="select" name="path" defaultValue={device?.path ?? "unverified"}>
            {Object.entries(DEVICE_PATHS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Nom dans les mesures reçues</span>
          <select className="select" name="origin" defaultValue={device?.origin ?? ""}>
            <option value="">Pas encore reçu, ou je ne sais pas</option>
            {[...new Set([...(device?.origin ? [device.origin] : []), ...origins])].map((o) => (
              <option key={o} value={o}>
                {o}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Objet de l&apos;inventaire</span>
          <select className="select" name="inventoryItemId" defaultValue={device?.inventoryItemId ?? ""}>
            <option value="">Aucun</option>
            {objects.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Coût récurrent, s&apos;il y en a un</span>
          <input className="input" name="recurringCost" maxLength={80} placeholder="aucun" defaultValue={device?.recurringCost ?? ""} />
        </label>
        <label className="field">
          <span>Prochaine échéance</span>
          <input className="input" type="date" name="renewsOn" defaultValue={device?.renewsOn ?? ""} />
        </label>
      </div>
      <fieldset className="stack" style={{ gap: 6 }}>
        <legend className="tiny soft">
          Fait foi pour (si une autre source donne la même mesure le même jour, c&apos;est la sienne qui compte ; demande un nom dans les
          mesures reçues)
        </legend>
        <div className="cluster">
          {kinds.map((k) => (
            <label key={k.kind} className="cluster">
              <input type="checkbox" name="authoritativeFor" value={k.kind} defaultChecked={device?.authoritativeFor.includes(k.kind)} />
              <span>{k.label}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <label className="field">
        <span>Notes</span>
        <textarea className="textarea" name="notes" rows={2} maxLength={1000} defaultValue={device?.notes ?? ""} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          {device ? "Enregistrer la fiche" : "Noter cet appareil"}
        </button>
      </div>
    </form>
  );
}

/** Effacer toutes les mesures reçues d'une provenance : geste à part, confirmé, définitif. */
export function EraseOriginButton({ source, origin, count }: { source: string; origin: string; count: number }) {
  const { busy, error, run } = useAction();
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() =>
          window.confirm(
            `Effacer les ${count} mesures reçues de « ${origin} » ? C'est définitif, et elles ne reviendront pas au prochain envoi.`,
          ) && void run(() => api("/api/medical/devices/erase", { body: { source, origin } }))
        }
      >
        Effacer ces mesures<span className="sr"> : {origin}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}
