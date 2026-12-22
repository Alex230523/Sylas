"use client";

/**
 * V7 C9 : les adresses postales d'une fiche (domicile, travail, autre). Elles partent vers iCloud avec la fiche,
 * comme les mails et les numéros. Le code pays d'Apple est gardé tant que le pays écrit ne change pas.
 */
export type AddressEntry = {
  label: string;
  street: string;
  postalCode: string;
  city: string;
  region: string;
  country: string;
  countryCode: string | null;
  /** Pays tel qu'il était à l'ouverture : changé, le code d'Apple ne vaut plus. */
  originalCountry: string;
};

export type AddressValue = {
  label: string | null;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  countryCode: string | null;
};

export const toEntry = (a: AddressValue): AddressEntry => ({
  label: a.label ?? "perso",
  street: a.street ?? "",
  postalCode: a.postalCode ?? "",
  city: a.city ?? "",
  region: a.region ?? "",
  country: a.country ?? "",
  countryCode: a.countryCode,
  originalCountry: a.country ?? "",
});

const text = (v: string) => v.trim() || null;

/** Les adresses à envoyer : une adresse sans rue, ville ni code postal est ignorée (un pays seul ne sert à rien). */
export function addressesOf(entries: AddressEntry[]): AddressValue[] {
  return entries
    .filter((e) => e.street.trim() || e.city.trim() || e.postalCode.trim())
    .map((e) => ({
      label: text(e.label),
      street: text(e.street),
      postalCode: text(e.postalCode),
      city: text(e.city),
      region: text(e.region),
      country: text(e.country),
      countryCode: e.country.trim() === e.originalCountry.trim() ? e.countryCode : null,
    }));
}

const LABELS = [
  { value: "perso", label: "Domicile" },
  { value: "travail", label: "Travail" },
  { value: "autre", label: "Autre" },
];

export function AddressList({
  entries,
  setEntries,
  disabled,
}: {
  entries: AddressEntry[];
  setEntries: (e: AddressEntry[]) => void;
  disabled: boolean;
}) {
  const update = (index: number, patch: Partial<AddressEntry>) => setEntries(entries.map((e, i) => (i === index ? { ...e, ...patch } : e)));
  return (
    <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }} disabled={disabled}>
      <legend className="lbl" style={{ marginBottom: 6 }}>
        Adresses postales
      </legend>
      {entries.map((entry, index) => {
        const known = LABELS.some((l) => l.value === entry.label);
        return (
          <fieldset key={index} className="form-grid" style={{ border: 0, padding: 0, margin: 0 }} aria-label={`Adresse ${index + 1}`}>
            <label className="field">
              <span>Type (adresse {index + 1})</span>
              <select
                className="select"
                value={known ? entry.label : "libre"}
                onChange={(e) => e.target.value !== "libre" && update(index, { label: e.target.value })}
              >
                {LABELS.map((l) => (
                  <option key={l.value} value={l.value}>
                    {l.label}
                  </option>
                ))}
                {!known && <option value="libre">{entry.label}</option>}
              </select>
            </label>
            <label className="field">
              <span>Rue et numéro (adresse {index + 1})</span>
              <input className="input" value={entry.street} maxLength={300} onChange={(e) => update(index, { street: e.target.value })} />
            </label>
            <label className="field">
              <span>Code postal (adresse {index + 1})</span>
              <input
                className="input"
                value={entry.postalCode}
                maxLength={20}
                onChange={(e) => update(index, { postalCode: e.target.value })}
              />
            </label>
            <label className="field">
              <span>Ville (adresse {index + 1})</span>
              <input className="input" value={entry.city} maxLength={160} onChange={(e) => update(index, { city: e.target.value })} />
            </label>
            <label className="field">
              <span>Région (adresse {index + 1})</span>
              <input className="input" value={entry.region} maxLength={160} onChange={(e) => update(index, { region: e.target.value })} />
            </label>
            <label className="field">
              <span>Pays (adresse {index + 1})</span>
              <input className="input" value={entry.country} maxLength={160} onChange={(e) => update(index, { country: e.target.value })} />
            </label>
            <div style={{ alignSelf: "end" }}>
              <button type="button" className="btn small danger" onClick={() => setEntries(entries.filter((_, i) => i !== index))}>
                Retirer<span className="sr"> l&apos;adresse {index + 1}</span>
              </button>
            </div>
          </fieldset>
        );
      })}
      <div>
        <button
          type="button"
          className="btn small"
          onClick={() =>
            setEntries([
              ...entries,
              toEntry({ label: "perso", street: null, postalCode: null, city: null, region: null, country: null, countryCode: null }),
            ])
          }
        >
          Ajouter une adresse postale
        </button>
      </div>
    </fieldset>
  );
}
