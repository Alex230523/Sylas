"use client";

import { useState } from "react";
import { parseLabText, type LabValue } from "@/domains/health/lab-format";
import { GENOME_PROVIDERS } from "@/domains/health/genome-format";
import { EMERGENCY_RELATIONS, telHref } from "@/domains/health/emergency-format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api, upload } from "../use-api";

type Option = { id: string; label: string };
const value = (data: FormData, key: string) => String(data.get(key) ?? "").trim() || null;
const number = (raw: string) => (raw.trim() === "" ? null : Number(raw.replace(",", ".")));

export type ProfileView = {
  bloodType: string | null;
  allergies: string | null;
  emergencyContacts: string | null;
  doctorId: string | null;
  insurer: string | null;
  organDonor: "yes" | "no" | "unknown";
  heightCm: number | null;
  idealWeightKg: number | null;
  notes: string | null;
};

/** La fiche de base : groupe sanguin, allergies, contacts d'urgence, médecin traitant… */
export function ProfileForm({
  profile,
  practitioners,
  bloodTypes,
}: {
  profile: ProfileView;
  practitioners: Option[];
  bloodTypes: readonly string[];
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const height = value(data, "heightCm");
        const idealWeight = value(data, "idealWeightKg");
        await run(
          () =>
            api("/api/medical/profile", {
              method: "PUT",
              body: {
                bloodType: value(data, "bloodType"),
                allergies: value(data, "allergies"),
                emergencyContacts: value(data, "emergencyContacts"),
                doctorId: value(data, "doctorId"),
                insurer: value(data, "insurer"),
                organDonor: value(data, "organDonor") ?? "unknown",
                heightCm: height ? Number(height) : null,
                idealWeightKg: idealWeight ? number(idealWeight) : null,
                notes: value(data, "notes"),
              },
            }),
          "Fiche enregistrée.",
        );
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Groupe sanguin</span>
          <select className="select" name="bloodType" defaultValue={profile.bloodType ?? ""}>
            <option value="">Je ne sais pas</option>
            {bloodTypes.map((t) => (
              <option key={t} value={t}>
                {t}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Taille (cm)</span>
          <input className="input" name="heightCm" inputMode="numeric" pattern="[0-9]{2,3}" defaultValue={profile.heightCm ?? ""} />
        </label>
        <label className="field">
          <span>Poids idéal (kg)</span>
          <input
            className="input"
            name="idealWeightKg"
            inputMode="decimal"
            pattern="[0-9]{2,3}([.,][0-9])?"
            defaultValue={profile.idealWeightKg === null ? "" : String(profile.idealWeightKg).replace(".", ",")}
            aria-describedby="ideal-weight-help"
          />
          <span id="ideal-weight-help" className="tiny soft">
            Affiché à côté de ton poids sur Aujourd&apos;hui, quand la zone santé est ouverte.
          </span>
        </label>
        <label className="field">
          <span>Médecin traitant</span>
          <select className="select" name="doctorId" defaultValue={profile.doctorId ?? ""}>
            <option value="">Aucun</option>
            {practitioners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Don d&apos;organes</span>
          <select className="select" name="organDonor" defaultValue={profile.organDonor}>
            <option value="unknown">Pas indiqué</option>
            <option value="yes">Oui</option>
            <option value="no">Non</option>
          </select>
        </label>
      </div>
      <label className="field">
        <span>Allergies et intolérances</span>
        <textarea className="textarea" name="allergies" rows={2} maxLength={1000} defaultValue={profile.allergies ?? ""} />
      </label>
      <label className="field">
        <span>Contacts d&apos;urgence (texte libre)</span>
        <textarea className="textarea" name="emergencyContacts" rows={2} maxLength={1000} defaultValue={profile.emergencyContacts ?? ""} />
      </label>
      <label className="field">
        <span>Mutuelle</span>
        <input className="input" name="insurer" maxLength={200} defaultValue={profile.insurer ?? ""} />
      </label>
      <label className="field">
        <span>Notes</span>
        <textarea className="textarea" name="notes" rows={2} maxLength={2000} defaultValue={profile.notes ?? ""} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer la fiche
        </button>
      </div>
    </form>
  );
}

type Row = { analyte: string; value: string; unit: string; low: string; high: string };
const emptyRow = (): Row => ({ analyte: "", value: "", unit: "", low: "", high: "" });
const toRow = (v: LabValue): Row => ({
  analyte: v.analyte,
  value: String(v.value).replace(".", ","),
  unit: v.unit ?? "",
  low: v.low === null ? "" : String(v.low).replace(".", ","),
  high: v.high === null ? "" : String(v.high).replace(".", ","),
});

/**
 * Une prise de sang : la date, qui l'a demandée, puis les valeurs. Le plus
 * rapide est de coller le compte rendu (une analyse par ligne) : SYLAS
 * remplit le tableau, qu'Alex relit avant d'enregistrer.
 */
export function LabReportForm({ practitioners, today }: { practitioners: Option[]; today: string }) {
  const { busy, error, notice, run, setError } = useAction();
  const [rows, setRows] = useState<Row[]>([emptyRow()]);
  const [pasted, setPasted] = useState("");
  const [skipped, setSkipped] = useState<string[]>([]);
  const set = (i: number, patch: Partial<Row>) => setRows((list) => list.map((r, j) => (j === i ? { ...r, ...patch } : r)));
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const values = rows
          .filter((r) => r.analyte.trim() && r.value.trim())
          .map((r) => ({
            analyte: r.analyte.trim(),
            value: number(r.value),
            unit: r.unit.trim() || null,
            low: number(r.low),
            high: number(r.high),
          }));
        if (values.some((v) => v.value === null || Number.isNaN(v.value) || Number.isNaN(v.low) || Number.isNaN(v.high))) {
          setError("Une valeur n'est pas un nombre : corrige-la dans le tableau.");
          return;
        }
        const ok = await run(
          () =>
            api("/api/medical/lab-reports", {
              body: {
                takenOn: String(data.get("takenOn")),
                practitionerId: value(data, "practitionerId"),
                lab: value(data, "lab"),
                notes: value(data, "notes"),
                values,
              },
            }),
          "Prise de sang enregistrée.",
        );
        if (ok) {
          form.reset();
          setRows([emptyRow()]);
          setPasted("");
          setSkipped([]);
        }
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Date de la prise de sang</span>
          <input className="input" type="date" name="takenOn" required max={today} defaultValue={today} />
        </label>
        <label className="field">
          <span>Demandée par</span>
          <select className="select" name="practitionerId" defaultValue="">
            <option value="">Personne en particulier</option>
            {practitioners.map((p) => (
              <option key={p.id} value={p.id}>
                {p.label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Laboratoire</span>
          <input className="input" name="lab" maxLength={200} />
        </label>
      </div>
      <label className="field">
        <span>Coller le compte rendu (une analyse par ligne)</span>
        <textarea
          className="textarea mono"
          rows={4}
          value={pasted}
          onChange={(e) => setPasted(e.target.value)}
          placeholder={"Ferritine 45 µg/L 30-400\nHémoglobine : 14,2 g/dL (13,0 - 17,0)"}
        />
      </label>
      <div>
        <button
          type="button"
          className="btn small"
          disabled={!pasted.trim()}
          onClick={() => {
            const parsed = parseLabText(pasted);
            const kept = rows.filter((r) => r.analyte.trim() || r.value.trim());
            setRows([...kept, ...parsed.values.map(toRow)].length ? [...kept, ...parsed.values.map(toRow)] : [emptyRow()]);
            setSkipped(parsed.skipped);
          }}
        >
          Remplir le tableau
        </button>
      </div>
      {skipped.length > 0 && (
        <p className="tiny muted" role="status">
          Lignes non reprises (sans valeur chiffrée) : {skipped.join(" · ")}
        </p>
      )}
      <div className="table-wrap lab-rows">
        <table className="table">
          <caption className="sr">Valeurs de la prise de sang</caption>
          <thead>
            <tr>
              <th scope="col">Analyse</th>
              <th scope="col">Valeur</th>
              <th scope="col">Unité</th>
              <th scope="col">Norme basse</th>
              <th scope="col">Norme haute</th>
              <th scope="col">
                <span className="sr">Retirer</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <input
                    className="input"
                    aria-label={`Analyse ${i + 1}`}
                    value={r.analyte}
                    maxLength={120}
                    onChange={(e) => set(i, { analyte: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input"
                    aria-label={`Valeur ${i + 1}`}
                    inputMode="decimal"
                    value={r.value}
                    onChange={(e) => set(i, { value: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input"
                    aria-label={`Unité ${i + 1}`}
                    value={r.unit}
                    maxLength={30}
                    onChange={(e) => set(i, { unit: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input"
                    aria-label={`Norme basse ${i + 1}`}
                    inputMode="decimal"
                    value={r.low}
                    onChange={(e) => set(i, { low: e.target.value })}
                  />
                </td>
                <td>
                  <input
                    className="input"
                    aria-label={`Norme haute ${i + 1}`}
                    inputMode="decimal"
                    value={r.high}
                    onChange={(e) => set(i, { high: e.target.value })}
                  />
                </td>
                <td>
                  <button
                    type="button"
                    className="btn small"
                    onClick={() => setRows((list) => (list.length > 1 ? list.filter((_, j) => j !== i) : [emptyRow()]))}
                  >
                    ×<span className="sr"> retirer la ligne {i + 1}</span>
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="cluster">
        <button type="button" className="btn small" onClick={() => setRows((list) => [...list, emptyRow()])}>
          Ajouter une ligne
        </button>
      </div>
      <label className="field">
        <span>Notes</span>
        <textarea className="textarea" name="notes" rows={2} maxLength={5000} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer la prise de sang
        </button>
      </div>
    </form>
  );
}

/** Le fichier brut d'un test génétique : envoyé tel quel, SYLAS n'en garde que rsid et génotype. */
export function GenomeUploadForm({ hasGenome }: { hasGenome: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(() => upload("/api/medical/genome", data), "Fichier lu et rangé (chiffré).");
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Fichier brut (.txt ou .csv, 40 Mo au plus)</span>
          <input className="input" type="file" name="file" required accept=".txt,.csv,.tsv,text/plain,text/csv" />
        </label>
        <label className="field">
          <span>Fournisseur</span>
          <select className="select" name="provider" defaultValue="">
            <option value="">Reconnaître seul</option>
            {Object.entries(GENOME_PROVIDERS).map(([id, label]) => (
              <option key={id} value={id}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Date du test (facultatif)</span>
          <input className="input" type="date" name="testedOn" />
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          {hasGenome ? "Remplacer le fichier" : "Envoyer le fichier"}
        </button>
      </div>
    </form>
  );
}

/** Suivre un marqueur : son rsid, un libellé à soi, une note. */
export function MarkerForm() {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/medical/genome/markers", {
              body: { rsid: String(data.get("rsid") ?? ""), label: value(data, "label"), note: value(data, "note") },
            }),
          "Marqueur suivi.",
        );
        if (ok) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Identifiant (rsid)</span>
          <input className="input mono" name="rsid" required placeholder="rs4988235" pattern="[rRiI][sS]?[0-9]+" maxLength={20} />
        </label>
        <label className="field">
          <span>Libellé</span>
          <input className="input" name="label" maxLength={120} />
        </label>
      </div>
      <label className="field">
        <span>Note</span>
        <textarea className="textarea" name="note" rows={2} maxLength={2000} />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          Suivre ce marqueur
        </button>
      </div>
    </form>
  );
}

// ── Contacts d'urgence (plan unique 36) ───────────────────────────────────

type Phone = { label: string | null; value: string };
export type EmergencyContactView = {
  id: string;
  position: number;
  personId: string | null;
  name: string;
  relation: string | null;
  relationLabel: string | null;
  phones: Phone[];
  chosenPhone: string | null;
  savedPhone: string | null;
  phone: string | null;
  phoneLabel: string | null;
  state: "active" | "merged" | "removed";
  notices: string[];
};
export type ChoosablePerson = { id: string; name: string; phones: readonly Phone[] };
export type EmergencySuggestionView = { personId: string; name: string; phone: string | null; reason: "phone" | "name" };

const RELATION_OPTIONS = Object.entries(EMERGENCY_RELATIONS);
const phoneText = (p: Phone) => (p.label ? `${p.value} (${p.label})` : p.value);
const simple = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/**
 * Les contacts d'urgence : des fiches du CRM, dans l'ordre où les appeler.
 * Ce qui les relie (lien, numéro choisi) reste dans la Santé ; la fiche du
 * contact, dans Contacts, n'en montre rien.
 */
export function EmergencyContactsEditor({
  contacts,
  people,
  freeText,
  suggestions,
}: {
  contacts: EmergencyContactView[];
  people: ChoosablePerson[];
  freeText: string | null;
  suggestions: EmergencySuggestionView[];
}) {
  const { busy, error, notice, run } = useAction();
  const move = (index: number, delta: number) => {
    const ids = contacts.map((c) => c.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(index + delta, 0, moved!);
    void run(() => api("/api/medical/emergency-contacts/ordre", { method: "PUT", body: { ids } }), "Ordre enregistré.");
  };
  return (
    <div className="stack">
      {contacts.length === 0 ? (
        <p className="muted">Aucun contact d&apos;urgence relié à une fiche pour l&apos;instant.</p>
      ) : (
        <ol className="list emergency-list" aria-label="Contacts d'urgence, dans l'ordre d'appel">
          {contacts.map((c, index) => (
            <li key={c.id} className="emergency-item" data-state={c.state}>
              <div className="row" style={{ flexWrap: "wrap", gap: 8 }}>
                <div className="stack" style={{ gap: 2 }}>
                  <span>
                    <span className="mono tiny">{c.position}.</span> <b>{c.name}</b>{" "}
                    {c.relationLabel && <span className="chip">{c.relationLabel}</span>}
                  </span>
                  {c.phone ? (
                    <a className="lnk mono" href={telHref(c.phone)}>
                      {c.phone}
                      {c.phoneLabel ? ` · ${c.phoneLabel}` : ""}
                    </a>
                  ) : (
                    <span className="tiny muted">Pas de numéro</span>
                  )}
                </div>
                <div className="cluster">
                  <button type="button" className="btn small" disabled={busy || index === 0} onClick={() => move(index, -1)}>
                    Monter<span className="sr"> {c.name}</span>
                  </button>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy || index === contacts.length - 1}
                    onClick={() => move(index, 1)}
                  >
                    Descendre<span className="sr"> {c.name}</span>
                  </button>
                  <button
                    type="button"
                    className="btn small danger"
                    disabled={busy}
                    onClick={() =>
                      window.confirm(`Retirer ${c.name} des contacts d'urgence ? Sa fiche reste dans Contacts.`) &&
                      void run(() => api(`/api/medical/emergency-contacts/${c.id}`, { method: "DELETE" }), "Contact retiré.")
                    }
                  >
                    Retirer<span className="sr"> {c.name}</span>
                  </button>
                </div>
              </div>
              {c.notices.map((text) => (
                <p key={text} className="tiny emergency-notice">
                  {text}
                </p>
              ))}
              <details>
                <summary className="tiny" style={{ cursor: "pointer" }}>
                  Modifier<span className="sr"> {c.name}</span>
                </summary>
                <EmergencyContactForm contact={c} people={people} />
              </details>
            </li>
          ))}
        </ol>
      )}
      <Feedback error={error} notice={notice} />

      {freeText && (
        <div className="stack emergency-freetext">
          <p className="tiny muted">Texte libre noté dans la fiche (gardé tel quel, tant que tu ne l&apos;effaces pas) :</p>
          <p style={{ whiteSpace: "pre-wrap", margin: 0 }}>{freeText}</p>
          {suggestions.length > 0 && (
            <ul className="list" aria-label="Fiches qui semblent nommées dans ce texte">
              {suggestions.map((s) => (
                <li key={s.personId} className="cluster">
                  <span>
                    {s.name}
                    <span className="tiny muted"> · {s.reason === "phone" ? "même numéro" : "même nom"}</span>
                  </span>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() =>
                      void run(
                        () => api("/api/medical/emergency-contacts", { body: { personId: s.personId, phone: s.phone } }),
                        "Contact associé.",
                      )
                    }
                  >
                    Associer<span className="sr"> {s.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <details>
        <summary className="tiny" style={{ cursor: "pointer" }}>
          Ajouter un contact d&apos;urgence
        </summary>
        <EmergencyContactForm people={people} />
      </details>
    </div>
  );
}

/** Ajouter (sans `contact`) ou modifier un contact : la fiche, le numéro à appeler, le lien. */
function EmergencyContactForm({ contact, people }: { contact?: EmergencyContactView; people: ChoosablePerson[] }) {
  const { busy, error, notice, run } = useAction();
  const current = contact?.personId ? (people.find((p) => p.id === contact.personId) ?? null) : null;
  const [chosen, setChosen] = useState<ChoosablePerson | null>(current);
  const [query, setQuery] = useState("");
  const q = simple(query.trim());
  const results = !chosen && q.length >= 2 ? people.filter((p) => simple(p.name).includes(q)).slice(0, 8) : [];
  // Une fiche retirée des contacts : seul le numéro gardé reste proposable, jusqu'à ce qu'Alex choisisse une autre fiche.
  const phones: readonly Phone[] = chosen ? chosen.phones : contact?.savedPhone ? [{ label: "noté", value: contact.savedPhone }] : [];
  const changePerson = !contact || contact.state === "removed";
  return (
    <form
      className="stack"
      style={{ marginTop: 8 }}
      onSubmit={submitHandler(async (data, form) => {
        const phone = value(data, "phone");
        const relation = value(data, "relation");
        if (!contact) {
          if (!chosen) return;
          const ok = await run(
            () => api("/api/medical/emergency-contacts", { body: { personId: chosen.id, phone, relation } }),
            "Contact d'urgence ajouté.",
          );
          if (ok) {
            form.reset();
            setChosen(null);
            setQuery("");
          }
          return;
        }
        const body: Record<string, unknown> = { phone, relation };
        if (chosen && chosen.id !== contact.personId) body.personId = chosen.id;
        await run(() => api(`/api/medical/emergency-contacts/${contact.id}`, { method: "PATCH", body }), "Contact modifié.");
      })}
    >
      {changePerson && (
        <label className="field">
          <span>{contact ? "Relier à une fiche des contacts" : "Personne (dans les contacts)"}</span>
          <input
            className="input"
            value={chosen ? chosen.name : query}
            onChange={(e) => {
              setChosen(null);
              setQuery(e.target.value);
            }}
            placeholder="Rechercher un nom"
            autoComplete="off"
            required={!contact}
          />
        </label>
      )}
      {results.length > 0 && (
        <ul className="list" aria-label="Personnes trouvées">
          {results.map((p) => (
            <li key={p.id}>
              <button type="button" className="btn small" onClick={() => setChosen(p)}>
                {p.name}
              </button>
            </li>
          ))}
        </ul>
      )}
      {(chosen || contact) && (
        <div className="form-grid">
          <label className="field">
            <span>Numéro à appeler</span>
            <select className="select" name="phone" defaultValue={contact?.chosenPhone ?? ""} key={chosen?.id ?? "aucune"}>
              <option value="">{chosen ? "Le premier de sa fiche" : "Aucun"}</option>
              {phones.map((p) => (
                <option key={p.value} value={p.value}>
                  {phoneText(p)}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Lien (facultatif)</span>
            <select className="select" name="relation" defaultValue={contact?.relation ?? ""}>
              <option value="">Non précisé</option>
              {RELATION_OPTIONS.map(([key, label]) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </div>
      )}
      {chosen && chosen.phones.length === 0 && (
        <p className="tiny emergency-notice">Pas de numéro sur sa fiche : ajoute-en un dans Contacts pour pouvoir l&apos;appeler.</p>
      )}
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy || (!contact && !chosen)}>
          {contact ? "Enregistrer" : "Ajouter"}
          {contact && <span className="sr"> {contact.name}</span>}
        </button>
      </div>
    </form>
  );
}
