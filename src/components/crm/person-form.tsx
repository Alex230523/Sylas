"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { EMAIL_LABEL_SUGGESTIONS, PHONE_LABEL_SUGGESTIONS } from "@/domains/crm/format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { AddressList, addressesOf, toEntry, type AddressEntry, type AddressValue } from "./address-list";

/**
 * Formulaire d'une personne (création et modification), fiche et CRM
 * ensemble. Les champs de la fiche (nom, adresses, téléphones, anniversaire,
 * note) partent vers les contacts iCloud ; le reste ne quitte pas SYLAS.
 */
type Entry = { label: string; value: string };
type Option = { id: string; label: string };

export type PersonFormData = {
  id?: string;
  givenName: string | null;
  familyName: string | null;
  organization: string | null;
  jobTitle: string | null;
  emails: { label: string | null; value: string }[];
  phones: { label: string | null; value: string }[];
  addresses: AddressValue[];
  birthday: { month: number; day: number; year: number | null } | null;
  notes: string | null;
  contextId: string | null;
  tags: string[];
  important: boolean;
  keepInTouchDays: number | null;
  giftIdeas: string | null;
  customFields: { label: string; value: string }[];
  /** Propres à SYLAS : jamais envoyées vers iCloud. */
  languages: string[];
};

export const EMPTY_PERSON: PersonFormData = {
  givenName: null,
  familyName: null,
  organization: null,
  jobTitle: null,
  emails: [],
  phones: [],
  addresses: [],
  birthday: null,
  notes: null,
  contextId: null,
  tags: [],
  important: false,
  keepInTouchDays: null,
  giftIdeas: null,
  customFields: [],
  languages: [],
};

const MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"];
const RHYTHMS = [
  { days: 14, label: "toutes les deux semaines" },
  { days: 30, label: "chaque mois" },
  { days: 60, label: "tous les deux mois" },
  { days: 90, label: "chaque trimestre" },
  { days: 180, label: "tous les six mois" },
  { days: 365, label: "chaque année" },
];

function EntryList({
  legend,
  name,
  entries,
  setEntries,
  suggestions,
  type,
  disabled,
}: {
  legend: string;
  name: string;
  entries: Entry[];
  setEntries: (e: Entry[]) => void;
  suggestions: readonly string[];
  type: "email" | "tel" | "text";
  disabled: boolean;
}) {
  const listId = `${name}-labels`;
  const update = (index: number, patch: Partial<Entry>) => setEntries(entries.map((e, i) => (i === index ? { ...e, ...patch } : e)));
  return (
    <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }} disabled={disabled}>
      <legend className="lbl" style={{ marginBottom: 6 }}>
        {legend}
      </legend>
      <datalist id={listId}>
        {suggestions.map((s) => (
          <option key={s} value={s} />
        ))}
      </datalist>
      {entries.map((entry, index) => (
        <div key={index} className="cluster" style={{ alignItems: "flex-end" }}>
          <label className="field" style={{ flex: "0 1 150px" }}>
            <span className="sr">
              Libellé {index + 1} ({legend.toLowerCase()})
            </span>
            <input
              className="input"
              list={listId}
              value={entry.label}
              maxLength={40}
              placeholder="libellé"
              onChange={(e) => update(index, { label: e.target.value })}
            />
          </label>
          <label className="field" style={{ flex: "1 1 220px" }}>
            <span className="sr">
              {legend} {index + 1}
            </span>
            <input
              className="input"
              type={type}
              value={entry.value}
              required
              maxLength={type === "email" ? 320 : 120}
              onChange={(e) => update(index, { value: e.target.value })}
            />
          </label>
          <button type="button" className="btn small danger" onClick={() => setEntries(entries.filter((_, i) => i !== index))}>
            Retirer
            <span className="sr">
              {" "}
              {legend.toLowerCase()} {index + 1}
            </span>
          </button>
        </div>
      ))}
      <div>
        <button type="button" className="btn small" onClick={() => setEntries([...entries, { label: suggestions[0] ?? "", value: "" }])}>
          Ajouter {type === "email" ? "une adresse" : type === "tel" ? "un numéro" : "un champ"}
        </button>
      </div>
    </fieldset>
  );
}

export function PersonForm({
  person = EMPTY_PERSON,
  nickname = null,
  contexts,
  icloudAvailable,
  syncedEditable = true,
}: {
  person?: PersonFormData;
  /** Le surnom montré à côté du nom. */
  nickname?: string | null;
  contexts: Option[];
  /** Un carnet iCloud modifiable est branché (création). */
  icloudAvailable: boolean;
  /** Les champs de la fiche se modifient (personne locale, ou carnet iCloud synchronisé). */
  syncedEditable?: boolean;
}) {
  const router = useRouter();
  const { busy, error, notice, run } = useAction();
  const editing = Boolean(person.id);
  const [emails, setEmails] = useState<Entry[]>(person.emails.map((e) => ({ label: e.label ?? "", value: e.value })));
  const [phones, setPhones] = useState<Entry[]>(person.phones.map((e) => ({ label: e.label ?? "", value: e.value })));
  const [fields, setFields] = useState<Entry[]>(person.customFields);
  const [addresses, setAddresses] = useState<AddressEntry[]>(person.addresses.map(toEntry));
  const disabledSynced = editing && !syncedEditable;

  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const text = (key: string) => String(data.get(key) ?? "").trim() || null;
        const day = Number(data.get("birthDay") || 0);
        const month = Number(data.get("birthMonth") || 0);
        const year = Number(data.get("birthYear") || 0);
        const rhythm = Number(data.get("keepInTouchDays") || 0);
        const synced = disabledSynced
          ? {}
          : {
              givenName: text("givenName"),
              familyName: text("familyName"),
              organization: text("organization"),
              jobTitle: text("jobTitle"),
              emails: emails.filter((e) => e.value.trim()).map((e) => ({ label: e.label.trim() || null, value: e.value.trim() })),
              addresses: addressesOf(addresses),
              phones: phones.filter((e) => e.value.trim()).map((e) => ({ label: e.label.trim() || null, value: e.value.trim() })),
              birthday: day && month ? { day, month, year: year || null } : null,
              notes: text("notes"),
            };
        const body = {
          ...synced,
          // Propre à SYLAS : n'entre jamais dans la fiche iCloud.
          nickname: text("nickname"),
          contextId: text("contextId"),
          tags: String(data.get("tags") ?? "")
            .split(",")
            .map((t) => t.trim())
            .filter(Boolean),
          important: data.get("important") === "on",
          keepInTouchDays: rhythm || null,
          giftIdeas: text("giftIdeas"),
          languages: [
            ...new Set(
              String(data.get("languages") ?? "")
                .split(",")
                .map((t) => t.trim())
                .filter((t) => t.length >= 2),
            ),
          ].slice(0, 10),
          customFields: fields
            .filter((f) => f.label.trim() && f.value.trim())
            .map((f) => ({ label: f.label.trim(), value: f.value.trim() })),
          ...(editing ? {} : { inICloud: data.get("inICloud") === "on" }),
        };
        let created: string | null = null;
        const ok = await run(
          async () => {
            if (editing) await api(`/api/people/${person.id}`, { method: "PATCH", body });
            else created = (await api<{ person: { id: string } }>("/api/people", { body })).person.id;
          },
          editing ? "Fiche enregistrée." : "",
        );
        if (ok && created) router.push(`/contacts/${created}`);
      })}
    >
      {disabledSynced && (
        <p className="alert" data-tone="warning">
          Ce carnet iCloud est en lecture seule ou n&apos;est plus synchronisé : seules les informations propres au CRM se modifient ici.
        </p>
      )}
      <fieldset className="form-grid" style={{ border: 0, padding: 0, margin: 0 }} disabled={disabledSynced}>
        <label className="field">
          <span>Prénom</span>
          <input className="input" name="givenName" defaultValue={person.givenName ?? ""} maxLength={200} autoComplete="off" />
        </label>
        <label className="field">
          <span>Nom</span>
          <input className="input" name="familyName" defaultValue={person.familyName ?? ""} maxLength={200} autoComplete="off" />
        </label>
        <label className="field">
          <span>Organisation</span>
          <input className="input" name="organization" defaultValue={person.organization ?? ""} maxLength={200} autoComplete="off" />
        </label>
        <label className="field">
          <span>Fonction</span>
          <input className="input" name="jobTitle" defaultValue={person.jobTitle ?? ""} maxLength={200} autoComplete="off" />
        </label>
      </fieldset>
      <label className="field">
        <span>Surnom (facultatif, dans SYLAS seulement)</span>
        <input className="input" name="nickname" defaultValue={nickname ?? ""} maxLength={80} autoComplete="off" />
      </label>
      <EntryList
        legend="Adresses mail"
        name="emails"
        type="email"
        entries={emails}
        setEntries={setEmails}
        suggestions={EMAIL_LABEL_SUGGESTIONS}
        disabled={disabledSynced}
      />
      <EntryList
        legend="Téléphones"
        name="phones"
        type="tel"
        entries={phones}
        setEntries={setPhones}
        suggestions={PHONE_LABEL_SUGGESTIONS}
        disabled={disabledSynced}
      />
      <AddressList entries={addresses} setEntries={setAddresses} disabled={disabledSynced} />
      <fieldset className="cluster" style={{ border: 0, padding: 0, margin: 0, alignItems: "flex-end" }} disabled={disabledSynced}>
        <legend className="lbl" style={{ marginBottom: 6 }}>
          Anniversaire
        </legend>
        <label className="field" style={{ flex: "0 1 90px" }}>
          <span>Jour</span>
          <input className="input" name="birthDay" type="number" min={1} max={31} defaultValue={person.birthday?.day ?? ""} />
        </label>
        <label className="field" style={{ flex: "0 1 160px" }}>
          <span>Mois</span>
          <select className="select" name="birthMonth" defaultValue={person.birthday?.month ?? ""}>
            <option value="">—</option>
            {MONTHS.map((m, i) => (
              <option key={m} value={i + 1}>
                {m}
              </option>
            ))}
          </select>
        </label>
        <label className="field" style={{ flex: "0 1 120px" }}>
          <span>Année (facultatif)</span>
          <input className="input" name="birthYear" type="number" min={1850} max={2200} defaultValue={person.birthday?.year ?? ""} />
        </label>
      </fieldset>
      <label className="field">
        <span>Note de la fiche (synchronisée avec iCloud)</span>
        <textarea className="textarea" name="notes" defaultValue={person.notes ?? ""} maxLength={5000} rows={3} disabled={disabledSynced} />
      </label>

      <hr className="divider" />
      <p className="tiny muted">Ce qui suit reste dans SYLAS et n&apos;est jamais envoyé à iCloud.</p>
      <div className="form-grid">
        <label className="field">
          <span>Contexte</span>
          <select className="select" name="contextId" defaultValue={person.contextId ?? ""}>
            <option value="">Aucun</option>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Étiquettes (séparées par des virgules)</span>
          <input className="input" name="tags" defaultValue={person.tags.join(", ")} maxLength={600} placeholder="famille, club, ami" />
        </label>
        <label className="field">
          <span>Prendre des nouvelles</span>
          <select className="select" name="keepInTouchDays" defaultValue={person.keepInTouchDays ?? ""}>
            <option value="">Pas de rappel</option>
            {RHYTHMS.map((r) => (
              <option key={r.days} value={r.days}>
                {r.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Langues parlées (séparées par des virgules, gardées dans SYLAS)</span>
          <input
            className="input"
            name="languages"
            defaultValue={person.languages.join(", ")}
            maxLength={400}
            placeholder="français, néerlandais"
          />
        </label>
        <label className="toggle" style={{ alignSelf: "end" }}>
          <input type="checkbox" name="important" defaultChecked={person.important} /> Personne importante
        </label>
      </div>
      <label className="field">
        <span>Idées cadeaux</span>
        <textarea className="textarea" name="giftIdeas" defaultValue={person.giftIdeas ?? ""} maxLength={2000} rows={2} />
      </label>
      <EntryList
        legend="Champs libres"
        name="custom"
        type="text"
        entries={fields}
        setEntries={setFields}
        suggestions={["Prénom des enfants", "Taille", "Plat préféré", "Rencontré à"]}
        disabled={false}
      />
      {!editing && (
        <label className="toggle">
          <input type="checkbox" name="inICloud" defaultChecked={icloudAvailable} disabled={!icloudAvailable} /> Créer aussi la fiche dans
          les contacts iCloud{!icloudAvailable && " (contacts iCloud non branchés)"}
        </label>
      )}
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          {editing ? "Enregistrer" : "Créer la personne"}
        </button>
      </div>
    </form>
  );
}
