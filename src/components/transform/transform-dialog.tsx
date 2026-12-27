"use client";

import Link from "@/components/link";
import { useEffect, useState, type ReactNode } from "react";
import { CATEGORIES } from "@/domains/documents/format";
import { TICKET_CATEGORIES, ticketLabel } from "@/domains/halloffame/format";
import type { TransformKind, TransformLink, TransformOption, TransformProposal, TransformSource } from "@/domains/transform/kinds";
import { Dialog } from "../dialog";
import { formatDay } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./transform.module.css";

/**
 * « Transformer en… » (Communication V7, étape 10B) : choisir une destination, corriger ce qui est prérempli, puis
 * confirmer une fois. L'écran dit ce qui manque, ce qui existe déjà et pourquoi une destination n'est pas possible.
 */
type Loaded = { proposal: TransformProposal; contexts: { id: string; label: string; project: boolean }[] };
type Result = TransformLink & { created: boolean };

const ICONS: Record<TransformKind, string> = {
  task: "M4 12l5 5L20 6",
  event: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  note: "M6 3h9l4 4v14H6zM9 11h7M9 15h7",
  expense: "M3 6h18v12H3zM3 10h18M7 15h4",
  application: "M4 8h16v11H4zM9 8V5h6v3M4 13h16",
  contact: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6",
  document: "M3 6h6l2 2h10v11H3z",
  booking: "M3 8h18v3a2 2 0 0 0 0 4v3H3v-3a2 2 0 0 0 0-4zM14 8v10",
  sponsor: "M12 4l2.4 5 5.6.7-4 3.9 1 5.4-5-2.7-5 2.7 1-5.4-4-3.9 5.6-.7z",
};

const text = (data: FormData, key: string) => String(data.get(key) ?? "").trim();
const optional = (data: FormData, key: string) => text(data, key) || null;
const amount = (data: FormData, key: string) => (text(data, key) ? Number(text(data, key).replace(",", ".")) : null);

export function TransformButton({ source, className = "btn small" }: { source: TransformSource; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={className} aria-haspopup="dialog" onClick={() => setOpen(true)}>
        Transformer en…
      </button>
      {open && <TransformDialog source={source} onClose={() => setOpen(false)} />}
    </>
  );
}

export function TransformDialog({ source, onClose }: { source: TransformSource; onClose: () => void }) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState("");
  const [kind, setKind] = useState<TransformKind | null>(null);
  const [another, setAnother] = useState(false);
  const [result, setResult] = useState<Result | null>(null);
  const { busy, error, run } = useAction();

  useEffect(() => {
    let live = true;
    api<Loaded>(`/api/transformer?source=${source.type}&id=${source.id}`)
      .then((data) => live && setLoaded(data))
      .catch((e: Error) => live && setFailed(e.message || "La source n'a pas pu être lue."));
    return () => {
      live = false;
    };
  }, [source.type, source.id]);

  const option = loaded?.proposal.options.find((o) => o.kind === kind);
  const from = source.type === "mail" ? "ce mail" : "ce message";
  const submit = (values: Record<string, unknown>) =>
    run(async () => {
      const { result: done } = await api<{ result: Result }>("/api/transformer", {
        body: { source, values: { kind, ...values }, another },
      });
      setResult(done);
    });

  let body: ReactNode;
  if (failed) body = <p role="alert">{failed}</p>;
  else if (!loaded) body = <p className="tiny muted">Lecture de {from}…</p>;
  else if (result)
    body = (
      <div className={styles.form}>
        <p role="status" className={styles.note}>
          {result.created ? "C'est fait" : "Cet élément existait déjà, rien n'a été créé"} : {result.label}.
          {result.kind === "document" && " Le fichier arrive dans la minute."}
        </p>
        <div className="cluster">
          <Link className="btn primary" href={result.href}>
            Ouvrir
          </Link>
          <button type="button" className="btn" onClick={onClose}>
            Revenir à {from}
          </button>
        </div>
      </div>
    );
  else if (!option)
    body = (
      <Choose
        options={loaded.proposal.options}
        onChoose={(k) => {
          setKind(k);
          setAnother(false);
        }}
      />
    );
  else if (option.existing.length > 0 && !another && option.kind !== "document")
    body = (
      <div className={styles.form}>
        <p className={styles.note}>Déjà là : {option.existing.map((l) => `« ${l.label} »`).join(", ")}.</p>
        <div className="cluster">
          <Link className="btn primary" href={option.existing[0]!.href}>
            Ouvrir
          </Link>
          {/* Une réservation d'un mail se range une seule fois. */}
          {!(option.kind === "booking" && source.type === "mail") && (
            <button type="button" className="btn" onClick={() => setAnother(true)}>
              {option.kind === "expense" ? "Relier une autre dépense" : "En créer un autre"}
            </button>
          )}
          <button type="button" className="btn" onClick={() => setKind(null)}>
            Autre destination
          </button>
        </div>
      </div>
    );
  else
    body = (
      <Fields
        key={option.kind}
        kind={option.kind}
        missing={option.missing}
        loaded={loaded}
        busy={busy}
        onSubmit={submit}
        onBack={() => setKind(null)}
        error={<Feedback error={error} />}
      />
    );

  return (
    <Dialog
      open
      onClose={onClose}
      title={option && !result ? `Transformer en ${option.label.toLowerCase()}` : "Transformer en…"}
      subtitle={`Depuis ${from}. Rien n'est créé avant ta confirmation.`}
    >
      {body}
    </Dialog>
  );
}

function Choose({ options, onChoose }: { options: TransformOption[]; onChoose: (kind: TransformKind) => void }) {
  const usable = options.filter((o) => !o.unavailable || o.existing.length > 0);
  const off = options.filter((o) => o.unavailable && o.existing.length === 0);
  return (
    <div className={styles.form}>
      <ul className={styles.grid} aria-label="Destinations">
        {usable.map((o) => (
          <li key={o.kind}>
            <button type="button" className={styles.tile} onClick={() => onChoose(o.kind)}>
              <span className={styles.icon} aria-hidden="true">
                <svg
                  width="16"
                  height="16"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.7"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d={ICONS[o.kind]} />
                </svg>
              </span>
              <span>
                {o.label}
                {o.existing.length > 0 && <span className={styles.done}>Déjà là</span>}
              </span>
            </button>
          </li>
        ))}
      </ul>
      {off.length > 0 && (
        <details>
          <summary className="tiny">Pas possible ici · {off.length}</summary>
          <ul className={styles.off}>
            {off.map((o) => (
              <li key={o.kind}>
                <b>{o.label}</b> : {o.unavailable}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

function Fields({
  kind,
  missing,
  loaded: { proposal, contexts },
  busy,
  onSubmit,
  onBack,
  error,
}: {
  kind: TransformKind;
  missing: string[];
  loaded: Loaded;
  busy: boolean;
  onSubmit: (values: Record<string, unknown>) => Promise<boolean>;
  onBack: () => void;
  error: ReactNode;
}) {
  const d = proposal.draft;
  const [calendar, setCalendar] = useState(d.calendars.find((c) => c.preferred)?.id ?? "");
  const shared = d.calendars.find((c) => c.id === calendar)?.shared;
  const projects = contexts.filter((c) => c.project);
  const titleField = (label = "Titre", value = d.title) => (
    <label className="field">
      <span>{label}</span>
      <input className="input" name="title" required maxLength={kind === "sponsor" ? 120 : 200} defaultValue={value} />
    </label>
  );
  const day = (name: string, label: string, value: string | null, required = false) => (
    <label className="field">
      <span>{label}</span>
      <input className="input" type="date" name={name} defaultValue={value ?? ""} required={required} />
    </label>
  );
  const time = (
    <label className="field">
      <span>Heure (vide : journée entière)</span>
      <input className="input" type="time" name="time" defaultValue={d.time ?? ""} />
    </label>
  );
  const euros = (name: string, label: string) => (
    <label className="field">
      <span>{label}</span>
      <input className="input" type="number" name={name} min={0} step="0.01" inputMode="decimal" defaultValue={d.amountEur ?? ""} />
    </label>
  );
  const context = (options: { id: string; label: string }[], required = false) => (
    <label className="field">
      <span>Projet ou casquette</span>
      <select
        className="input select"
        name="contextId"
        required={required}
        defaultValue={options.some((o) => o.id === d.project) ? d.project! : ""}
      >
        <option value="">{required ? "Choisir…" : "Aucun"}</option>
        {options.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );

  const FIELDS: Record<TransformKind, { fields: ReactNode; values: (data: FormData) => Record<string, unknown>; submit: string }> = {
    task: {
      submit: "Créer la tâche",
      fields: (
        <>
          {titleField()}
          <div className={styles.row}>
            {day("dueOn", "Échéance", d.dueOn)}
            {context(contexts)}
          </div>
        </>
      ),
      values: (data) => ({ title: text(data, "title"), dueOn: optional(data, "dueOn"), contextId: optional(data, "contextId") }),
    },
    event: {
      submit: "Créer l'événement",
      fields: (
        <>
          {titleField()}
          <div className={styles.row}>
            {day("date", "Jour", d.date, true)}
            {time}
            <label className="field">
              <span>Durée (minutes)</span>
              <input className="input" type="number" name="durationMinutes" min={5} max={1440} step={5} defaultValue={60} />
            </label>
          </div>
          <label className="field">
            <span>Lieu</span>
            <input className="input" name="location" maxLength={500} />
          </label>
          <label className="field">
            <span>Calendrier</span>
            <select className="input select" name="calendarId" required value={calendar} onChange={(e) => setCalendar(e.target.value)}>
              <option value="">Choisir…</option>
              {d.calendars.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                  {c.shared ? " (vu par tes proches)" : ""}
                </option>
              ))}
            </select>
          </label>
          {shared && <p className={styles.note}>Tes proches verront le titre et l&apos;heure de cet événement.</p>}
          {d.doubts.length > 0 && <p className="tiny muted">{d.doubts.join(" ")}</p>}
        </>
      ),
      values: (data) => ({
        title: text(data, "title"),
        calendarId: text(data, "calendarId"),
        date: text(data, "date"),
        time: optional(data, "time"),
        durationMinutes: Number(text(data, "durationMinutes")) || 60,
        location: optional(data, "location"),
      }),
    },
    note: {
      submit: "Créer la note",
      fields: (
        <>
          {titleField()}
          <label className="field">
            <span>Texte, à garder ou à couper</span>
            <textarea className="input" name="text" rows={8} maxLength={5000} defaultValue={d.text} />
          </label>
          {context(contexts)}
        </>
      ),
      values: (data) => ({ title: text(data, "title"), text: text(data, "text"), contextId: optional(data, "contextId") }),
    },
    expense: {
      submit: "Relier cette dépense",
      fields: (
        <fieldset className={styles.choices}>
          <legend className="tiny muted">
            Dépenses déjà relevées
            {d.amountEur !== null ? ` (${d.amountEur.toLocaleString("fr-BE", { style: "currency", currency: "EUR" })} annoncés)` : ""}. La
            relier n&apos;en crée pas une seconde.
          </legend>
          {d.expenses.map((e, i) => (
            <label key={e.id} className={styles.choice}>
              <input type="radio" name="transactionId" value={e.id} required defaultChecked={i === 0 && e.exact} />
              <span>
                {e.title}
                {e.exact && <b> · même montant</b>}
              </span>
              <span className="mono">
                {e.amountEur.toLocaleString("fr-BE", { style: "currency", currency: "EUR" })} · {formatDay(e.bookedOn)}
              </span>
            </label>
          ))}
        </fieldset>
      ),
      values: (data) => ({ transactionId: text(data, "transactionId") }),
    },
    application: {
      submit: "Créer le dossier",
      fields: (
        <>
          {titleField("Titre du dossier", `Candidature : ${d.title}`.slice(0, 200))}
          <div className={styles.row}>
            {day("filingOn", "À déposer avant le", d.dueOn)}
            {euros("requestedEur", "Montant demandé (€)")}
          </div>
          {context(contexts)}
          <p className="tiny muted">Un dossier est un projet de Tâches, avec sa date de dépôt.</p>
        </>
      ),
      values: (data) => ({
        title: text(data, "title"),
        filingOn: optional(data, "filingOn"),
        requestedEur: amount(data, "requestedEur"),
        contextId: optional(data, "contextId"),
      }),
    },
    contact: {
      submit: "Créer la fiche",
      fields: (
        <>
          <div className={styles.row}>
            <label className="field">
              <span>Prénom</span>
              <input className="input" name="givenName" maxLength={100} defaultValue={d.person.givenName} />
            </label>
            <label className="field">
              <span>Nom</span>
              <input className="input" name="familyName" maxLength={100} defaultValue={d.person.familyName} />
            </label>
          </div>
          <label className="field">
            <span>Adresse mail</span>
            <input className="input" type="email" name="email" maxLength={320} defaultValue={d.person.email} />
          </label>
          <label className="field">
            <span>Organisation</span>
            <input className="input" name="organization" maxLength={200} />
          </label>
          <label className="toggle">
            <input type="checkbox" name="inICloud" />
            <span>Ajouter aussi à mes contacts iCloud</span>
          </label>
        </>
      ),
      values: (data) => ({
        givenName: text(data, "givenName"),
        familyName: text(data, "familyName"),
        email: text(data, "email"),
        organization: text(data, "organization"),
        inICloud: data.get("inICloud") === "on",
      }),
    },
    document: {
      submit: "Ranger dans Documents",
      fields: (
        <>
          <label className="field">
            <span>Pièce jointe</span>
            <select className="input select" name="attachmentId" required defaultValue={d.attachments.find((a) => !a.status)?.id ?? ""}>
              {d.attachments.map((a) => (
                <option key={a.id} value={a.id} disabled={a.status !== null}>
                  {a.name}
                  {a.status ? " (déjà demandé)" : ""}
                </option>
              ))}
            </select>
          </label>
          {titleField()}
          <label className="field">
            <span>Catégorie</span>
            <select className="input select" name="category" defaultValue="administratif">
              {Object.entries(CATEGORIES).map(([id, label]) => (
                <option key={id} value={id}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        </>
      ),
      values: (data) => ({ attachmentId: text(data, "attachmentId"), title: text(data, "title"), category: text(data, "category") }),
    },
    booking: {
      submit: "Ranger la réservation",
      fields: (
        <>
          {titleField()}
          <label className="field">
            <span>Sorte</span>
            <select className="input select" name="category" required defaultValue="">
              <option value="">Choisir…</option>
              {TICKET_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {ticketLabel(c)}
                </option>
              ))}
            </select>
          </label>
          <div className={styles.row}>
            {day("date", "Jour", d.date, true)}
            {time}
            {day("endsOn", "Jusqu'au", null)}
          </div>
          <div className={styles.row}>
            <label className="field">
              <span>Ville</span>
              <input className="input" name="city" maxLength={160} />
            </label>
            {euros("price", "Prix (€)")}
          </div>
          {proposal.source.type === "mail" && (
            <label className="toggle">
              <input type="checkbox" name="calendar" />
              <span>Ajouter aussi à l&apos;agenda</span>
            </label>
          )}
        </>
      ),
      values: (data) => ({
        title: text(data, "title"),
        category: text(data, "category"),
        date: text(data, "date"),
        time: optional(data, "time"),
        endsOn: optional(data, "endsOn"),
        city: optional(data, "city"),
        price: amount(data, "price"),
        calendar: data.get("calendar") === "on",
      }),
    },
    sponsor: {
      submit: "Créer l'opportunité",
      fields: (
        <>
          {titleField(
            "Sponsor",
            (d.person.organization || [d.person.givenName, d.person.familyName].filter(Boolean).join(" ") || d.title).slice(0, 120),
          )}
          {context(projects, true)}
          <div className={styles.row}>
            {euros("amountEur", "Montant espéré (€)")}
            {day("nextOn", "Prochaine étape le", d.dueOn)}
          </div>
          <label className="field">
            <span>Prochaine étape</span>
            <input className="input" name="nextStep" maxLength={200} />
          </label>
          <p className="tiny muted">Une opportunité n&apos;entre dans aucun total : ni promis, ni accordé.</p>
        </>
      ),
      values: (data) => ({
        name: text(data, "title"),
        contextId: text(data, "contextId"),
        amountEur: amount(data, "amountEur"),
        nextOn: optional(data, "nextOn"),
        nextStep: optional(data, "nextStep"),
      }),
    },
  };
  const { fields, values, submit } = FIELDS[kind];
  return (
    <form className={styles.form} onSubmit={submitHandler((data) => onSubmit(values(data)))}>
      {d.privateMode && (
        <p className={styles.note}>Conversation privée : rien de son texte n&apos;est recopié. Écris toi-même ce que tu veux garder.</p>
      )}
      {missing.length > 0 && <p className="tiny muted">À compléter : {missing.join(", ")}.</p>}
      {fields}
      {error}
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy}>
          {submit}
        </button>
        <button type="button" className="btn" onClick={onBack}>
          Autre destination
        </button>
      </div>
    </form>
  );
}
