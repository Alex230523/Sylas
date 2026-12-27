"use client";

import { useRouter } from "next/navigation";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api, upload } from "../use-api";

/**
 * Formulaires des biens immobiliers (ADR 0068) : la fiche, un bail, une charge
 * récurrente, un document relié. Chaque écriture passe par une action de
 * Finances ; relier un document passe par les liens universels.
 */
export type Option = { id: string; label: string };

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const optional = (value: FormDataEntryValue | null) => text(value) || null;
const amount = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};
const integer = (value: FormDataEntryValue | null) => (text(value) ? Number(text(value)) : null);
const euros = (cents: number | null | undefined) => (cents === null || cents === undefined ? "" : String(cents / 100));

function Choice({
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
      <select className="select" name={name} defaultValue={value ?? (empty !== undefined ? "" : options[0]?.id)}>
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

function Money({ label, name, value, required }: { label: string; name: string; value?: number | null; required?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input
        className="input"
        name={name}
        inputMode="decimal"
        pattern="[0-9 ]*[.,]?[0-9]{0,2}"
        defaultValue={euros(value)}
        required={required}
      />
    </label>
  );
}

function Day({ label, name, value, required }: { label: string; name: string; value?: string | null; required?: boolean }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input className="input" type="date" name={name} defaultValue={value ?? ""} required={required} />
    </label>
  );
}

export type PropertyValues = {
  id: string;
  name: string;
  notes: string | null;
  kind: string;
  role: string;
  stage: string;
  usedByMe: boolean;
  street: string | null;
  postalCode: string | null;
  city: string | null;
  country: string;
  region: string | null;
  surfaceM2: number | null;
  bedrooms: number | null;
  builtYear: number | null;
  acquiredOn: string | null;
  priceCents: number | null;
  feesCents: number | null;
  valueCents: number | null;
  valuedOn: string | null;
  expectedRentCents: number | null;
  sharePct: number;
  pebClass: string | null;
  pebValidUntil: string | null;
  cadastralIncomeCents: number | null;
};

export type PropertyChoices = { kinds: Option[]; roles: Option[]; stages: Option[]; regions: Option[]; pebClasses: Option[] };

/** La fiche d'un bien : à créer (le strict nécessaire, le reste se complète ensuite) ou à modifier. */
export function PropertyForm({ property, choices }: { property?: PropertyValues; choices: PropertyChoices }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const editing = Boolean(property);
  return (
    <form
      className="form-grid"
      aria-label={editing ? "Fiche du bien" : "Ajouter un bien"}
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          name: text(data.get("name")),
          kind: text(data.get("kind")),
          role: text(data.get("role")),
          stage: text(data.get("stage")),
          usedByMe: data.get("usedByMe") === "on",
          street: optional(data.get("street")),
          postalCode: optional(data.get("postalCode")),
          city: optional(data.get("city")),
          country: text(data.get("country")).toUpperCase() || "BE",
          region: optional(data.get("region")),
          ...(editing
            ? {
                notes: optional(data.get("notes")),
                surfaceM2: amount(data.get("surfaceM2")),
                bedrooms: integer(data.get("bedrooms")),
                builtYear: integer(data.get("builtYear")),
                acquiredOn: optional(data.get("acquiredOn")),
                price: amount(data.get("price")),
                fees: amount(data.get("fees")),
                value: amount(data.get("value")),
                valuedOn: optional(data.get("valuedOn")),
                expectedRent: amount(data.get("expectedRent")),
                sharePct: amount(data.get("sharePct")) ?? 100,
                pebClass: optional(data.get("pebClass")),
                pebValidUntil: optional(data.get("pebValidUntil")),
                cadastralIncome: amount(data.get("cadastralIncome")),
              }
            : {}),
        };
        if (editing) {
          await run(() => api(`/api/finances/biens/${property!.id}`, { method: "PATCH", body }), "Fiche enregistrée.");
        } else {
          const ok = await run(async () => {
            const { id } = await api<{ id: string }>("/api/finances/biens", { body });
            router.push(`/finances/biens/${id}`);
          });
          if (ok) form.reset();
        }
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Nom du bien</span>
        <input
          className="input"
          name="name"
          required
          maxLength={200}
          defaultValue={property?.name}
          placeholder="Appartement rue des Tilleuls"
        />
      </label>
      <Choice label="Type" name="kind" options={choices.kinds} value={property?.kind} />
      <Choice label="Je suis" name="role" options={choices.roles} value={property?.role} />
      <Choice label="Où en est-il ?" name="stage" options={choices.stages} value={property?.stage} />
      <label className="cluster" style={{ gap: 6, gridColumn: "1 / -1" }}>
        <input type="checkbox" name="usedByMe" defaultChecked={property?.usedByMe ?? false} />
        <span>J&apos;utilise ce logement (j&apos;y habite ou je m&apos;en sers moi-même)</span>
      </label>
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Rue et numéro (facultatif)</span>
        <input className="input" name="street" maxLength={200} defaultValue={property?.street ?? ""} autoComplete="off" />
      </label>
      <label className="field">
        <span>Code postal</span>
        <input className="input" name="postalCode" maxLength={20} defaultValue={property?.postalCode ?? ""} autoComplete="off" />
      </label>
      <label className="field">
        <span>Commune</span>
        <input className="input" name="city" maxLength={100} defaultValue={property?.city ?? ""} autoComplete="off" />
      </label>
      <label className="field">
        <span>Pays (deux lettres)</span>
        <input
          className="input"
          name="country"
          maxLength={2}
          pattern="[A-Za-z]{2}"
          defaultValue={property?.country ?? "BE"}
          autoComplete="off"
        />
      </label>
      <Choice label="Région (en Belgique)" name="region" options={choices.regions} value={property?.region} empty="—" />
      {editing && (
        <>
          <label className="field">
            <span>Surface (m²)</span>
            <input className="input" name="surfaceM2" inputMode="decimal" defaultValue={property?.surfaceM2 ?? ""} />
          </label>
          <label className="field">
            <span>Chambres</span>
            <input className="input" name="bedrooms" inputMode="numeric" pattern="[0-9]*" defaultValue={property?.bedrooms ?? ""} />
          </label>
          <label className="field">
            <span>Année de construction</span>
            <input className="input" name="builtYear" inputMode="numeric" pattern="[0-9]*" defaultValue={property?.builtYear ?? ""} />
          </label>
          <Day label="Acheté ou loué depuis le" name="acquiredOn" value={property?.acquiredOn} />
          <Money label="Prix d'achat ou prix demandé (€)" name="price" value={property?.priceCents} />
          <Money label="Frais d'achat : notaire, droits (€)" name="fees" value={property?.feesCents} />
          <Money label="Valeur estimée aujourd'hui (€)" name="value" value={property?.valueCents} />
          <Day label="Estimation du" name="valuedOn" value={property?.valuedOn} />
          <Money label="Loyer attendu par mois, sans bail (€)" name="expectedRent" value={property?.expectedRentCents} />
          <label className="field">
            <span>Ma part (%)</span>
            <input className="input" name="sharePct" inputMode="decimal" defaultValue={property?.sharePct ?? 100} />
          </label>
          <Choice label="Certificat PEB" name="pebClass" options={choices.pebClasses} value={property?.pebClass} empty="— (pas noté)" />
          <Day label="PEB valable jusqu'au" name="pebValidUntil" value={property?.pebValidUntil} />
          <Money label="Revenu cadastral non indexé (€)" name="cadastralIncome" value={property?.cadastralIncomeCents} />
          <label className="field" style={{ gridColumn: "1 / -1" }}>
            <span>Notes</span>
            <textarea className="input" name="notes" rows={3} maxLength={5000} defaultValue={property?.notes ?? ""} />
          </label>
        </>
      )}
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn" disabled={busy}>
          {editing ? "Enregistrer la fiche" : "Ajouter le bien"}
        </button>
      </div>
    </form>
  );
}

export type LeaseValues = {
  id: string;
  kind: string;
  counterpartId: string | null;
  /** Nom noté à la main (sans fiche des Contacts). */
  counterpartName: string | null;
  startsOn: string;
  endsOn: string | null;
  endedOn: string | null;
  rentCents: number;
  chargesCents: number;
  chargesKind: string;
  depositCents: number | null;
  depositKind: string | null;
  paymentDay: number | null;
  noticeMonths: number | null;
  registeredOn: string | null;
  inventoryOn: string | null;
  notes: string | null;
  signedOn: string | null;
  baseRentCents: number | null;
};

export type LeaseChoices = { kinds: Option[]; chargesKinds: Option[]; depositKinds: Option[]; contacts: Option[] };

/** Un bail : à ajouter au bien, ou à modifier. `other` nomme l'autre partie (« Locataire » ou « Bailleur »). */
export function LeaseForm({
  propertyId,
  lease,
  other,
  choices,
}: {
  propertyId: string;
  lease?: LeaseValues;
  other: string;
  choices: LeaseChoices;
}) {
  const { busy, error, notice, run } = useAction();
  const editing = Boolean(lease);
  return (
    <form
      className="form-grid"
      aria-label={editing ? "Modifier le bail" : "Ajouter un bail"}
      onSubmit={submitHandler(async (data, form) => {
        const contactId = optional(data.get("counterpartId"));
        const body = {
          kind: text(data.get("kind")),
          counterpartId: contactId,
          // Une fiche choisie l'emporte : le nom à la main ne sert que sans fiche.
          counterpartName: contactId ? null : optional(data.get("counterpartName")),
          startsOn: text(data.get("startsOn")),
          endsOn: optional(data.get("endsOn")),
          endedOn: optional(data.get("endedOn")),
          rent: amount(data.get("rent")) ?? 0,
          charges: amount(data.get("charges")) ?? 0,
          chargesKind: text(data.get("chargesKind")),
          deposit: amount(data.get("deposit")),
          depositKind: optional(data.get("depositKind")),
          paymentDay: integer(data.get("paymentDay")),
          noticeMonths: integer(data.get("noticeMonths")),
          registeredOn: optional(data.get("registeredOn")),
          inventoryOn: optional(data.get("inventoryOn")),
          notes: optional(data.get("notes")),
          signedOn: optional(data.get("signedOn")),
          baseRent: amount(data.get("baseRent")),
        };
        if (editing) {
          await run(() => api(`/api/finances/baux/${lease!.id}`, { method: "PATCH", body }), "Bail enregistré.");
        } else if (await run(() => api(`/api/finances/biens/${propertyId}/baux`, { body }), "Bail ajouté.")) {
          form.reset();
        }
      })}
    >
      <Choice
        label={`${other} (fiche des Contacts)`}
        name="counterpartId"
        options={choices.contacts}
        value={lease?.counterpartId}
        empty="—"
      />
      <label className="field">
        <span>{other} sans fiche : son nom</span>
        <input
          className="input"
          name="counterpartName"
          maxLength={200}
          defaultValue={lease?.counterpartId ? "" : (lease?.counterpartName ?? "")}
          autoComplete="off"
        />
      </label>
      <Choice label="Type de bail" name="kind" options={choices.kinds} value={lease?.kind} />
      <Day label="Signé le" name="signedOn" value={lease?.signedOn} />
      <Day label="Début (entrée en vigueur)" name="startsOn" value={lease?.startsOn} required />
      <Day label="Terme prévu (vide : pas de terme)" name="endsOn" value={lease?.endsOn} />
      <Day label="Départ réel (quand il a eu lieu)" name="endedOn" value={lease?.endedOn} />
      <Money label="Loyer par mois (€)" name="rent" value={lease?.rentCents} required />
      <Money label="Loyer de base du contrat (vide : le même)" name="baseRent" value={lease?.baseRentCents} />
      <Money label="Charges par mois (€)" name="charges" value={lease?.chargesCents ?? 0} />
      <Choice label="Les charges sont" name="chargesKind" options={choices.chargesKinds} value={lease?.chargesKind} />
      <Money label="Garantie locative (€)" name="deposit" value={lease?.depositCents} />
      <Choice label="Garantie placée" name="depositKind" options={choices.depositKinds} value={lease?.depositKind} empty="—" />
      <label className="field">
        <span>Jour du paiement (1 à 31)</span>
        <input className="input" name="paymentDay" inputMode="numeric" pattern="[0-9]*" defaultValue={lease?.paymentDay ?? ""} />
      </label>
      <label className="field">
        <span>Préavis (mois)</span>
        <input className="input" name="noticeMonths" inputMode="numeric" pattern="[0-9]*" defaultValue={lease?.noticeMonths ?? ""} />
      </label>
      <Day label="Bail enregistré le" name="registeredOn" value={lease?.registeredOn} />
      <Day label="État des lieux d'entrée le" name="inventoryOn" value={lease?.inventoryOn} />
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Notes</span>
        <textarea className="input" name="notes" rows={2} maxLength={5000} defaultValue={lease?.notes ?? ""} />
      </label>
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn small" disabled={busy}>
          {editing ? "Enregistrer le bail" : "Ajouter le bail"}
        </button>
      </div>
    </form>
  );
}

export type ChargeValues = {
  id: string;
  label: string;
  category: string;
  amountCents: number;
  period: string;
  recoverable: boolean;
  startsOn: string | null;
  endsOn: string | null;
};

/** Une charge récurrente : à ajouter au bien, ou à modifier. */
export function ChargeForm({
  propertyId,
  charge,
  categories,
  periods,
  owner,
}: {
  propertyId: string;
  charge?: ChargeValues;
  categories: Option[];
  periods: Option[];
  /** Un locataire ne refacture rien : la case « refacturée » ne lui est pas proposée. */
  owner: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const editing = Boolean(charge);
  return (
    <form
      className="form-grid"
      aria-label={editing ? `Modifier la charge ${charge!.label}` : "Ajouter une charge"}
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          label: text(data.get("label")),
          category: text(data.get("category")),
          amount: amount(data.get("amount")) ?? 0,
          period: text(data.get("period")),
          recoverable: owner && data.get("recoverable") === "on",
          startsOn: optional(data.get("startsOn")),
          endsOn: optional(data.get("endsOn")),
        };
        if (editing) {
          await run(() => api(`/api/finances/charges-biens/${charge!.id}`, { method: "PATCH", body }), "Charge enregistrée.");
        } else if (await run(() => api(`/api/finances/biens/${propertyId}/charges`, { body }), "Charge ajoutée.")) {
          form.reset();
        }
      })}
    >
      <label className="field">
        <span>Charge</span>
        <input className="input" name="label" required maxLength={120} defaultValue={charge?.label} placeholder="Assurance incendie" />
      </label>
      <Choice label="Sorte" name="category" options={categories} value={charge?.category ?? "autre"} />
      <Money label="Montant (€)" name="amount" value={charge?.amountCents} required />
      <Choice label="Rythme" name="period" options={periods} value={charge?.period ?? "an"} />
      <Day label="Depuis le (facultatif)" name="startsOn" value={charge?.startsOn} />
      <Day label="Jusqu'au (facultatif)" name="endsOn" value={charge?.endsOn} />
      {owner && (
        <label className="cluster" style={{ gap: 6, gridColumn: "1 / -1" }}>
          <input type="checkbox" name="recoverable" defaultChecked={charge?.recoverable ?? false} />
          <span>Refacturée au locataire (elle ne pèse pas sur ce que le bien rapporte)</span>
        </label>
      )}
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn small" disabled={busy}>
          {editing ? "Enregistrer la charge" : "Ajouter la charge"}
        </button>
      </div>
    </form>
  );
}

/** Retirer un bien, un bail ou une charge, après confirmation. */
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

/** Relier un document des Documents au bien : lien universel « Pièce jointe de » (document → bien). */
export function DocumentLink({ propertyId, options }: { propertyId: string; options: Option[] }) {
  const { busy, error, notice, run } = useAction();
  if (!options.length) return null;
  return (
    <form
      className="cluster"
      aria-label="Relier un document"
      onSubmit={submitHandler(async (data) => {
        const id = text(data.get("documentId"));
        if (id)
          await run(() => api(`/api/items/${id}/links`, { body: { toItemId: propertyId, relation: "attached_to" } }), "Document relié.");
      })}
    >
      <Choice label="Document des Documents" name="documentId" options={options} empty="—" />
      <button type="submit" className="btn small" disabled={busy}>
        Relier
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Défaire un lien universel (document relié). */
export function UnlinkButton({ linkId, label }: { linkId: string; label: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() => void run(() => api(`/api/links/${linkId}`, { method: "DELETE" }))}
      >
        Délier<span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

export type LoanValues = {
  id: string;
  label: string;
  principalCents: number;
  ratePct: number;
  months: number;
  firstPaymentOn: string | null;
};

/** Le prêt d'un bien : à ajouter, ou à modifier. La durée se note en années. */
export function LoanForm({ propertyId, loan }: { propertyId: string; loan?: LoanValues }) {
  const { busy, error, notice, run } = useAction();
  const editing = Boolean(loan);
  return (
    <form
      className="form-grid"
      aria-label={editing ? `Modifier le prêt ${loan!.label}` : "Ajouter un prêt"}
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          label: text(data.get("label")) || "Prêt",
          principal: amount(data.get("principal")) ?? 0,
          ratePct: amount(data.get("ratePct")) ?? 0,
          months: Math.round((amount(data.get("years")) ?? 0) * 12),
          firstPaymentOn: optional(data.get("firstPaymentOn")),
        };
        if (editing) {
          await run(() => api(`/api/finances/prets-biens/${loan!.id}`, { method: "PATCH", body }), "Prêt enregistré.");
        } else if (await run(() => api(`/api/finances/biens/${propertyId}/prets`, { body }), "Prêt ajouté.")) {
          form.reset();
        }
      })}
    >
      <label className="field">
        <span>Prêt (banque, nom)</span>
        <input className="input" name="label" maxLength={120} defaultValue={loan?.label ?? ""} placeholder="Prêt" />
      </label>
      <Money label="Capital emprunté (€)" name="principal" value={loan?.principalCents} required />
      <label className="field">
        <span>Taux annuel (%)</span>
        <input className="input" name="ratePct" inputMode="decimal" required defaultValue={loan?.ratePct ?? ""} />
      </label>
      <label className="field">
        <span>Durée (années)</span>
        <input className="input" name="years" inputMode="decimal" required defaultValue={loan ? loan.months / 12 : ""} />
      </label>
      <Day label="Première mensualité (vide : pas commencé)" name="firstPaymentOn" value={loan?.firstPaymentOn} />
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn small" disabled={busy}>
          {editing ? "Enregistrer le prêt" : "Ajouter le prêt"}
        </button>
      </div>
    </form>
  );
}

export type IssueValues = {
  id: string;
  title: string;
  notes: string | null;
  kind: string;
  status: string;
  openedOn: string;
  resolvedOn: string | null;
  quoteCents: number | null;
  costCents: number | null;
  payer: string | null;
  contactId: string | null;
};

export type IssueChoices = { kinds: Option[]; statuses: Option[]; payers: Option[]; contacts: Option[] };

/** Un problème ou des travaux : à noter sur le bien (le strict nécessaire), ou à mettre à jour. */
export function IssueForm({ propertyId, issue, choices }: { propertyId: string; issue?: IssueValues; choices: IssueChoices }) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const editing = Boolean(issue);
  return (
    <form
      className="form-grid"
      aria-label={editing ? "Modifier le problème" : "Noter un problème"}
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          title: text(data.get("title")),
          kind: text(data.get("kind")),
          openedOn: optional(data.get("openedOn")),
          notes: optional(data.get("notes")),
          contactId: optional(data.get("contactId")),
          ...(editing
            ? {
                status: text(data.get("status")),
                resolvedOn: optional(data.get("resolvedOn")),
                quote: amount(data.get("quote")),
                cost: amount(data.get("cost")),
                payer: optional(data.get("payer")),
              }
            : {}),
        };
        if (editing) {
          await run(() => api(`/api/finances/problemes-biens/${issue!.id}`, { method: "PATCH", body }), "Problème enregistré.");
        } else {
          const ok = await run(async () => {
            const { id } = await api<{ id: string }>(`/api/finances/biens/${propertyId}/problemes`, { body });
            router.push(`/finances/biens/${propertyId}/problemes/${id}`);
          });
          if (ok) form.reset();
        }
      })}
    >
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Problème ou travaux</span>
        <input className="input" name="title" required maxLength={200} defaultValue={issue?.title} placeholder="Fuite sous l'évier" />
      </label>
      <Choice label="Sorte" name="kind" options={choices.kinds} value={issue?.kind} />
      <Day label="Depuis le (vide : aujourd'hui)" name="openedOn" value={issue?.openedOn} />
      <Choice label="Artisan, syndic, assureur (Contacts)" name="contactId" options={choices.contacts} value={issue?.contactId} empty="—" />
      {editing && (
        <>
          <Choice label="État" name="status" options={choices.statuses} value={issue?.status} />
          <Day label="Réglé le (vide : aujourd'hui si réglé)" name="resolvedOn" value={issue?.resolvedOn} />
          <Money label="Devis (€)" name="quote" value={issue?.quoteCents} />
          <Money label="Coût final (€)" name="cost" value={issue?.costCents} />
          <Choice label="Qui paie" name="payer" options={choices.payers} value={issue?.payer} empty="— (pas encore décidé)" />
        </>
      )}
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Notes</span>
        <textarea className="input" name="notes" rows={editing ? 4 : 2} maxLength={5000} defaultValue={issue?.notes ?? ""} />
      </label>
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn small" disabled={busy}>
          {editing ? "Enregistrer le problème" : "Noter le problème"}
        </button>
      </div>
    </form>
  );
}

/** Passer un problème à « réglé » (ou le rouvrir) d'un clic. */
export function IssueStatusButton({ issueId, resolved }: { issueId: string; resolved: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={() =>
          void run(
            () => api(`/api/finances/problemes-biens/${issueId}`, { method: "PATCH", body: { status: resolved ? "en_cours" : "regle" } }),
            resolved ? "Problème rouvert." : "Problème réglé : sa tâche est terminée.",
          )
        }
      >
        {resolved ? "Rouvrir ce problème" : "Marquer comme réglé"}
      </button>
      <Feedback error={error} notice={notice} />
    </>
  );
}

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

/**
 * Déposer une photo, un devis ou une facture sur un problème : le fichier est
 * rangé dans le coffre de Documents (comme tout dépôt), puis relié au problème
 * par le lien universel « Pièce jointe de ».
 */
export function IssueUpload({ issueId, categories }: { issueId: string; categories: Option[] }) {
  const { busy, error, notice, run, setError } = useAction();
  return (
    <form
      className="form-grid"
      aria-label="Déposer une photo ou un document"
      onSubmit={submitHandler(async (data, form) => {
        const file = data.get("fichier");
        if (!(file instanceof File) || file.size === 0) return;
        if (file.size > MAX_UPLOAD_BYTES) {
          setError("Fichier trop lourd : 20 Mo au plus.");
          return;
        }
        if (!text(data.get("titre"))) data.set("titre", file.name.replace(/\.[^.]+$/, "").slice(0, 200) || "Document");
        const ok = await run(async () => {
          const { id } = await upload<{ id: string }>("/api/documents/coffre", data);
          await api(`/api/items/${id}/links`, { body: { toItemId: issueId, relation: "attached_to" } });
        }, "Fichier rangé dans Documents et relié au problème.");
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Fichier (photo ou PDF, 20 Mo au plus)</span>
        <input
          className="input"
          type="file"
          name="fichier"
          required
          accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.heic"
        />
      </label>
      <label className="field">
        <span>Titre (vide : le nom du fichier)</span>
        <input className="input" name="titre" maxLength={200} autoComplete="off" />
      </label>
      <Choice label="Rangé comme" name="categorie" options={categories} />
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn small" disabled={busy}>
          Déposer
        </button>
      </div>
    </form>
  );
}

/** Saisir à la main un montant reçu ou payé pour un bien : ce qu'Actual ne voit pas. */
export function MovementForm({ propertyId, today }: { propertyId: string; today: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      aria-label="Saisir un mouvement"
      onSubmit={submitHandler(async (data, form) => {
        const body = {
          bookedOn: text(data.get("bookedOn")),
          amount: amount(data.get("amount")) ?? 0,
          direction: text(data.get("direction")),
          label: text(data.get("label")),
        };
        if (await run(() => api(`/api/finances/biens/${propertyId}/mouvements`, { body }), "Mouvement saisi.")) form.reset();
      })}
    >
      <Day label="Date" name="bookedOn" value={today} required />
      <Money label="Montant (€)" name="amount" required />
      <Choice
        label="Sens"
        name="direction"
        options={[
          { id: "in", label: "Reçu" },
          { id: "out", label: "Payé" },
        ]}
      />
      <label className="field">
        <span>Libellé</span>
        <input className="input" name="label" required maxLength={200} placeholder="Loyer de mars en liquide" />
      </label>
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn small" disabled={busy}>
          Saisir le mouvement
        </button>
      </div>
    </form>
  );
}

/** Une règle : les transactions dont le libellé contient ce texte comptent pour le bien. */
export function RuleForm({ propertyId, directions }: { propertyId: string; directions: Option[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="form-grid"
      aria-label="Ajouter une règle"
      onSubmit={submitHandler(async (data, form) => {
        const body = { pattern: text(data.get("pattern")), direction: text(data.get("direction")) };
        if (await run(() => api(`/api/finances/biens/${propertyId}/regles`, { body }), "Règle ajoutée.")) form.reset();
      })}
    >
      <label className="field">
        <span>Le libellé contient</span>
        <input
          className="input"
          name="pattern"
          required
          minLength={3}
          maxLength={120}
          placeholder="nom du locataire, syndic…"
          autoComplete="off"
        />
      </label>
      <Choice label="Compter" name="direction" options={directions} />
      <div style={{ gridColumn: "1 / -1" }}>
        <Feedback error={error} notice={notice} />
        <button type="submit" className="btn small" disabled={busy}>
          Ajouter la règle
        </button>
      </div>
    </form>
  );
}

/** Rattacher une transaction récente au bien : lien universel « Fait partie de » (transaction → bien). */
export function TransactionLink({ propertyId, options }: { propertyId: string; options: Option[] }) {
  const { busy, error, notice, run } = useAction();
  if (!options.length) return <p className="tiny muted">Aucune transaction récente à proposer.</p>;
  return (
    <form
      className="cluster"
      aria-label="Rattacher une transaction"
      onSubmit={submitHandler(async (data) => {
        const id = text(data.get("transactionId"));
        if (id)
          await run(() => api(`/api/items/${id}/links`, { body: { toItemId: propertyId, relation: "part_of" } }), "Transaction rattachée.");
      })}
    >
      <Choice label="Transaction des 4 derniers mois" name="transactionId" options={options} empty="—" />
      <button type="submit" className="btn small" disabled={busy}>
        Rattacher
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
