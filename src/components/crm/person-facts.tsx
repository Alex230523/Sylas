"use client";

import Link from "@/components/link";
import { useRef, useState } from "react";
import {
  FIELD_GROUPS,
  PERSON_FIELDS,
  PERSON_FIELD_IDS,
  fieldInfo,
  timeIn,
  type FieldGroup,
  type PersonFact,
  type PersonField,
} from "@/domains/crm/person-fields";
import { Dialog } from "../dialog";
import { submitHandler } from "../forms";
import { formatDayYear } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { NodePicker, type PickedNode } from "./node-picker";
import styles from "./person-details.module.css";

export type FactView = Omit<PersonFact, "updatedAt"> & { updatedOn: string };
const PATH = "/api/contacts/details";
const GROUPS = Object.keys(FIELD_GROUPS) as FieldGroup[];

/** La valeur d'un détail, lisible : une date en toutes lettres, un fuseau avec l'heure qu'il est. */
export function FactValue({ fact }: { fact: Pick<FactView, "field" | "value" | "detail" | "linked"> }) {
  const { input } = fieldInfo(fact.field);
  const time = input === "timezone" ? timeIn(fact.value) : null;
  return (
    <>
      {fact.linked ? (
        <Link href={`/contacts/${fact.linked.id}`}>
          {fact.value}
          {fact.linked.name !== fact.value && <span className="sr"> (fiche de {fact.linked.name})</span>}
        </Link>
      ) : input === "date" ? (
        formatDayYear(fact.value)
      ) : (
        fact.value
      )}
      {/* L'heure est celle de l'affichage : le serveur et le navigateur peuvent différer d'une minute. */}
      {time && (
        <span className="tiny muted" suppressHydrationWarning>
          {" "}
          · il y est {time}
        </span>
      )}
      {fact.detail && <span className="tiny muted"> · {fact.detail}</span>}
    </>
  );
}

function FactForm({ personId, fact, taken, onDone }: { personId: string; fact?: FactView; taken: PersonField[]; onDone: () => void }) {
  const { busy, error, notice, run } = useAction();
  const choices = PERSON_FIELD_IDS.filter((f) => PERSON_FIELDS[f].many || !taken.includes(f));
  const [field, setField] = useState<PersonField>(fact?.field ?? choices[0]!);
  const info = fieldInfo(field);
  const [linked, setLinked] = useState<PickedNode | null>(
    fact?.linked ? { id: fact.linked.id, kind: "person", label: fact.linked.name } : null,
  );
  const value = useRef<HTMLInputElement>(null);
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const ok = await run(() =>
          api(PATH, {
            body: {
              personId,
              id: fact?.id ?? null,
              field,
              value: String(data.get("value")),
              detail: String(data.get("detail") ?? ""),
              isPrimary: data.get("isPrimary") === "on",
              linkedPersonId: info.person ? (linked?.id ?? null) : null,
              declareRelation: data.get("declareRelation") === "on",
            },
          }),
        );
        if (ok) onDone();
      })}
    >
      {!fact && (
        <label className="field">
          <span>Champ</span>
          <select className="select" value={field} onChange={(e) => setField(e.target.value as PersonField)}>
            {GROUPS.map((g) => {
              const fields = choices.filter((f) => PERSON_FIELDS[f].group === g);
              return (
                fields.length > 0 && (
                  <optgroup key={g} label={FIELD_GROUPS[g]}>
                    {fields.map((f) => (
                      <option key={f} value={f}>
                        {PERSON_FIELDS[f].label}
                      </option>
                    ))}
                  </optgroup>
                )
              );
            })}
          </select>
        </label>
      )}
      <label className="field" key={field}>
        <span>{fact ? info.label : "Valeur"}</span>
        <input
          ref={value}
          className="input"
          name="value"
          type={info.input === "date" ? "date" : "text"}
          required
          maxLength={500}
          defaultValue={fact?.value ?? ""}
          placeholder={info.placeholder}
          autoComplete="off"
        />
      </label>
      {info.detail && (
        <label className="field">
          <span>{info.detail} (facultatif)</span>
          <input className="input" name="detail" maxLength={200} defaultValue={fact?.detail ?? ""} autoComplete="off" />
        </label>
      )}
      {info.person && (
        <>
          <NodePicker
            label="Sa fiche (facultatif)"
            value={linked}
            onChange={(node) => {
              setLinked(node);
              if (node && value.current && !value.current.value.trim()) value.current.value = node.label;
            }}
            organizations={false}
            mentions={false}
            exclude={personId}
          />
          {linked && info.person.typeId && (
            <label className="toggle">
              <input type="checkbox" name="declareRelation" /> Déclarer aussi ce lien dans « Relations »
            </label>
          )}
        </>
      )}
      {info.many && (
        <label className="toggle">
          <input type="checkbox" name="isPrimary" defaultChecked={fact?.isPrimary} /> Valeur principale
        </label>
      )}
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}

/** Les détails d'une fiche : seuls les champs remplis se montrent, les autres se proposent dans « Ajouter ». */
export function PersonFacts({ personId, facts }: { personId: string; facts: FactView[] }) {
  const [editing, setEditing] = useState<FactView | "new" | null>(null);
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      {facts.length === 0 && <p className="empty">Aucun détail noté.</p>}
      <div className={styles.groups}>
        {GROUPS.map((g) => {
          const rows = facts.filter((f) => PERSON_FIELDS[f.field].group === g);
          return (
            rows.length > 0 && (
              <section key={g} aria-labelledby={`details-${g}`}>
                <h3 id={`details-${g}`} className="lbl tiny">
                  {FIELD_GROUPS[g]}
                </h3>
                <ul className={styles.rows}>
                  {rows.map((f) => {
                    const { label } = PERSON_FIELDS[f.field];
                    return (
                      <li key={f.id} className={styles.row}>
                        <span className={styles.text}>
                          <span className={styles.label}>
                            {label}
                            {f.isPrimary && " · principal"} · noté le {formatDayYear(f.updatedOn)}
                          </span>
                          <FactValue fact={f} />
                        </span>
                        <span className="cluster">
                          <button type="button" className="btn small" onClick={() => setEditing(f)}>
                            Corriger<span className="sr"> {`${label} : ${f.value}`}</span>
                          </button>
                          <button
                            type="button"
                            className="btn small danger"
                            disabled={busy}
                            onClick={() =>
                              window.confirm(`Retirer « ${label} : ${f.value} » ?`) &&
                              run(() => api(`${PATH}/${f.id}`, { method: "DELETE" }), "Détail retiré.")
                            }
                          >
                            Retirer<span className="sr"> {`${label} : ${f.value}`}</span>
                          </button>
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>
            )
          );
        })}
      </div>
      <div>
        <button type="button" className="btn small" onClick={() => setEditing("new")}>
          Ajouter un détail
        </button>
      </div>
      <Feedback error={error} notice={notice} />
      <Dialog
        open={editing !== null}
        onClose={() => setEditing(null)}
        title={editing === "new" ? "Ajouter un détail" : "Corriger un détail"}
        subtitle="Reste dans SYLAS : ni iCloud, ni export, ni IA."
      >
        <FactForm
          personId={personId}
          fact={editing && editing !== "new" ? editing : undefined}
          taken={facts.map((f) => f.field)}
          onDone={() => setEditing(null)}
        />
      </Dialog>
    </div>
  );
}
