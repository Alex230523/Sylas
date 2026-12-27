"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { WISH_PRIORITIES, WISH_PRIORITY_LABELS, WISH_SEASONS, WISH_SEASON_LABELS, type WishDetails } from "@/domains/travel/wish-compare";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Souhaits de voyage (atlas, lot 14) : noter une envie et son détail, la
 * retirer, en faire un voyage. Toutes les cases sont facultatives : une case
 * vide reste vide, rien n'est deviné.
 */
type CountryOption = { code: string; name: string };

const text = (value: FormDataEntryValue | null) => String(value ?? "").trim();
const whole = (value: FormDataEntryValue | null) => (text(value) ? Number(text(value)) : null);
/** « 1 200,50 » ou « 1200.5 » → 1200.5 ; vide → null ; illisible → NaN (le serveur le refuse). */
const euros = (value: FormDataEntryValue | null) => {
  const raw = text(value).replace(/\s|€/g, "").replace(",", ".");
  return raw ? Number(raw) : null;
};
const amount = (cents: number | null) => (cents === null ? "" : String(cents / 100).replace(".", ","));

function read(data: FormData) {
  return {
    priority: whole(data.get("priority")),
    season: text(data.get("season")) || null,
    year: whole(data.get("year")),
    days: whole(data.get("days")),
    budget: euros(data.get("budget")),
    saved: euros(data.get("saved")),
    activities: text(data.get("activities")) || null,
  };
}

function DetailFields({ wish, year }: { wish?: WishDetails & { activities: string | null }; year: number }) {
  return (
    <>
      <div className="cluster" style={{ alignItems: "flex-end" }}>
        <label className="field">
          <span>Priorité</span>
          <select className="select" name="priority" defaultValue={wish?.priority ?? ""}>
            <option value="">—</option>
            {WISH_PRIORITIES.map((p) => (
              <option key={p} value={p}>
                {WISH_PRIORITY_LABELS[p]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Saison</span>
          <select className="select" name="season" defaultValue={wish?.season ?? ""}>
            <option value="">—</option>
            {WISH_SEASONS.map((s) => (
              <option key={s} value={s}>
                {WISH_SEASON_LABELS[s]}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Année visée</span>
          <input
            className="input mono"
            name="year"
            type="number"
            min={2000}
            max={2100}
            step={1}
            placeholder={String(year + 1)}
            defaultValue={wish?.year ?? ""}
            style={{ width: "7em" }}
          />
        </label>
        <label className="field">
          <span>Durée (jours)</span>
          <input
            className="input mono"
            name="days"
            type="number"
            min={1}
            max={365}
            step={1}
            defaultValue={wish?.days ?? ""}
            style={{ width: "6em" }}
          />
        </label>
        <label className="field">
          <span>Budget (€)</span>
          <input
            className="input mono"
            name="budget"
            inputMode="decimal"
            pattern="\s*\d[\d\s]*([.,]\d{1,2})?\s*€?\s*"
            defaultValue={amount(wish?.budgetCents ?? null)}
            style={{ width: "8em" }}
          />
        </label>
        <label className="field">
          <span>Déjà mis de côté (€)</span>
          <input
            className="input mono"
            name="saved"
            inputMode="decimal"
            pattern="\s*\d[\d\s]*([.,]\d{1,2})?\s*€?\s*"
            defaultValue={amount(wish?.savedCents ?? null)}
            style={{ width: "8em" }}
          />
        </label>
      </div>
      <label className="field">
        <span>Ce que je veux y faire, où dormir, où manger</span>
        <textarea className="input" name="activities" rows={3} maxLength={2000} defaultValue={wish?.activities ?? ""} />
      </label>
    </>
  );
}

/** Un nouveau souhait : un lieu où aller un jour. */
export function WishCreateForm({ countries, year }: { countries: CountryOption[]; year: number }) {
  const { busy, error, errorCode, notice, run } = useAction();
  const [round, setRound] = useState(0);
  return (
    <form
      key={round}
      className="stack"
      aria-label="Ajouter un souhait"
      onSubmit={submitHandler(async (data) => {
        const body = { name: text(data.get("name")), countryCode: text(data.get("countryCode")) || null, ...read(data) };
        if (await run(() => api("/api/voyages/souhaits", { body }), "Souhait ajouté.")) setRound((r) => r + 1);
      })}
    >
      <div className="cluster" style={{ alignItems: "flex-end" }}>
        <label className="field">
          <span>Lieu</span>
          <input className="input" name="name" required maxLength={200} />
        </label>
        <label className="field">
          <span>Pays</span>
          <select className="select" name="countryCode" defaultValue="">
            <option value="">—</option>
            {countries.map((c) => (
              <option key={c.code} value={c.code}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      </div>
      <DetailFields year={year} />
      <Feedback error={error} notice={notice} code={errorCode} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Ajouter le souhait
        </button>
      </div>
    </form>
  );
}

/** Le détail d'un souhait, sur la fiche du lieu. */
export function WishForm({
  placeId,
  wish,
  year,
  removable,
}: {
  placeId: string;
  wish: WishDetails & { activities: string | null };
  year: number;
  removable: boolean;
}) {
  const { busy, error, errorCode, notice, run } = useAction();
  return (
    <form
      className="stack"
      aria-label="Détail du souhait"
      onSubmit={submitHandler(async (data) => {
        await run(() => api(`/api/voyages/lieux/${placeId}/souhait`, { method: "PUT", body: read(data) }), "Souhait enregistré.");
      })}
    >
      <DetailFields wish={wish} year={year} />
      <Feedback error={error} notice={notice} code={errorCode} />
      <div className="row" style={{ justifyContent: "flex-start", gap: 8 }}>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer le souhait
        </button>
        {removable && (
          <button
            type="button"
            className="btn"
            disabled={busy}
            onClick={() => void run(() => api(`/api/voyages/lieux/${placeId}/souhait`, { method: "DELETE" }), "Retiré des souhaits.")}
          >
            Retirer des souhaits
          </button>
        )}
      </div>
    </form>
  );
}

/** « En faire un voyage » : avec des dates, un voyage à venir ; sans, une idée de voyage. Ouvre le voyage créé. */
export function WishPlanForm({ placeId, today }: { placeId: string; today: string }) {
  const router = useRouter();
  const { busy, error, errorCode, run } = useAction();
  return (
    <form
      className="stack"
      aria-label="En faire un voyage"
      onSubmit={submitHandler(async (data) => {
        const body = { startsOn: text(data.get("startsOn")) || null, endsOn: text(data.get("endsOn")) || null };
        let tripId = "";
        const done = await run(async () => {
          tripId = (await api<{ id: string }>(`/api/voyages/lieux/${placeId}/souhait/voyage`, { body })).id;
        });
        if (done && tripId) router.push(`/voyages/${tripId}`);
      })}
    >
      <div className="cluster" style={{ alignItems: "flex-end" }}>
        <label className="field">
          <span>Premier jour</span>
          <input className="input mono" type="date" name="startsOn" min={today} />
        </label>
        <label className="field">
          <span>Dernier jour</span>
          <input className="input mono" type="date" name="endsOn" min={today} />
        </label>
        <button type="submit" className="btn" disabled={busy}>
          En faire un voyage
        </button>
      </div>
      <p className="tiny soft" style={{ margin: 0 }}>
        Sans dates, le voyage est créé comme une idée. Ce lieu en devient la première étape, avec le budget noté ici.
      </p>
      <Feedback error={error} notice="" code={errorCode} />
    </form>
  );
}

type WishLinkView = { id: string; url: string; label: string | null; host: string };
type WishCompanionView = { personId: string; name: string };

/**
 * Liens et compagnons d'un souhait. Un lien est seulement un lien à cliquer : SYLAS ne va jamais le lire.
 * `companions` à null : module Contacts éteint, rien n'est montré.
 */
export function WishExtrasForms({
  placeId,
  links,
  companions,
  people,
}: {
  placeId: string;
  links: WishLinkView[];
  companions: WishCompanionView[] | null;
  people: { id: string; name: string }[];
}) {
  const { busy, error, errorCode, run } = useAction();
  const base = `/api/voyages/lieux/${placeId}/souhait`;
  const noted = new Set((companions ?? []).map((c) => c.personId));
  const free = people.filter((p) => !noted.has(p.id));
  return (
    <div className="stack" style={{ gap: 12 }}>
      <section aria-label="Liens du souhait" className="stack" style={{ gap: 6 }}>
        <h3 className="tiny" style={{ margin: 0 }}>
          Liens
        </h3>
        {links.length > 0 && (
          <ul className="list" style={{ gap: 4 }}>
            {links.map((link) => (
              <li key={link.id} className="row" style={{ flexWrap: "wrap" }}>
                <span style={{ overflowWrap: "anywhere" }}>
                  <a href={link.url} target="_blank" rel="noopener noreferrer nofollow">
                    {link.label ?? link.host}
                  </a>
                  {link.label && <span className="tiny soft"> · {link.host}</span>}
                </span>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => void run(() => api(`${base}/liens/${link.id}`, { method: "DELETE" }))}
                >
                  Retirer<span className="sr"> le lien {link.label ?? link.host}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
        <form
          className="cluster"
          style={{ alignItems: "flex-end" }}
          aria-label="Ajouter un lien"
          onSubmit={submitHandler(async (data, form) => {
            const body = { url: text(data.get("url")), label: text(data.get("label")) || null };
            if (await run(() => api(`${base}/liens`, { body }))) form.reset();
          })}
        >
          <label className="field">
            <span>Adresse (https://…)</span>
            <input className="input mono" name="url" type="url" required maxLength={2000} pattern="https?://.+" />
          </label>
          <label className="field">
            <span>Libellé (facultatif)</span>
            <input className="input" name="label" maxLength={200} />
          </label>
          <button type="submit" className="btn" disabled={busy}>
            Garder le lien
          </button>
        </form>
      </section>
      {companions && (
        <section aria-label="Compagnons du souhait" className="stack" style={{ gap: 6 }}>
          <h3 className="tiny" style={{ margin: 0 }}>
            Avec qui
          </h3>
          {companions.length > 0 && (
            <ul className="list" style={{ gap: 4 }}>
              {companions.map((c) => (
                <li key={c.personId} className="row" style={{ flexWrap: "wrap" }}>
                  <Link href={`/contacts/${c.personId}`}>{c.name}</Link>
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() => void run(() => api(`${base}/compagnons/${c.personId}`, { method: "DELETE" }))}
                  >
                    Retirer<span className="sr"> {c.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          {free.length > 0 && (
            <form
              className="cluster"
              style={{ alignItems: "flex-end" }}
              aria-label="Ajouter un compagnon"
              onSubmit={submitHandler(async (data, form) => {
                if (await run(() => api(`${base}/compagnons`, { body: { personId: text(data.get("personId")) } }))) form.reset();
              })}
            >
              <label className="field">
                <span>Personne du carnet</span>
                <select className="select" name="personId" required defaultValue="">
                  <option value="">—</option>
                  {free.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="btn" disabled={busy}>
                Noter ce compagnon
              </button>
            </form>
          )}
          <p className="tiny soft" style={{ margin: 0 }}>
            Notés par toi seulement. Quand ce souhait devient un voyage, ils deviennent ses accompagnants.
          </p>
        </section>
      )}
      <Feedback error={error} notice="" code={errorCode} />
    </div>
  );
}

/** Ajouter une tâche qui prépare ce souhait. La tâche vit ensuite dans Tâches : c'est là qu'elle se coche et se modifie. */
export function WishTaskForm({ placeId }: { placeId: string }) {
  const { busy, error, errorCode, run } = useAction();
  return (
    <div className="stack" style={{ gap: 6 }}>
      <form
        className="cluster"
        style={{ alignItems: "flex-end" }}
        aria-label="Ajouter une tâche au souhait"
        onSubmit={submitHandler(async (data, form) => {
          const body = { title: text(data.get("title")), dueOn: text(data.get("dueOn")) || null };
          if (await run(() => api(`/api/voyages/lieux/${placeId}/souhait/taches`, { body }))) form.reset();
        })}
      >
        <label className="field">
          <span>À faire pour ce souhait</span>
          <input className="input" name="title" required maxLength={200} />
        </label>
        <label className="field">
          <span>Pour le (facultatif)</span>
          <input className="input" name="dueOn" type="date" />
        </label>
        <button type="submit" className="btn" disabled={busy}>
          Ajouter la tâche
        </button>
      </form>
      <Feedback error={error} notice="" code={errorCode} />
    </div>
  );
}

type WishDocumentView = { id: string; title: string; categoryLabel: string; expiresOn: string | null; expired: boolean };

/**
 * Les documents reliés à un souhait (passeport, assurance, réservation). Seuls le titre, la catégorie et la date
 * d'expiration sont montrés ; le fichier reste dans Documents. Un document de santé n'est jamais proposé.
 */
export function WishDocumentsForm({
  placeId,
  documents,
  candidates,
}: {
  placeId: string;
  documents: WishDocumentView[];
  candidates: { id: string; title: string; categoryLabel: string }[];
}) {
  const { busy, error, errorCode, run } = useAction();
  const base = `/api/voyages/lieux/${placeId}/souhait/documents`;
  const day = (date: string) => date.split("-").reverse().join("/");
  return (
    <section aria-label="Documents du souhait" className="stack" style={{ gap: 6 }}>
      <h3 className="tiny" style={{ margin: 0 }}>
        Documents
      </h3>
      {documents.length > 0 && (
        <ul className="list" style={{ gap: 4 }}>
          {documents.map((doc) => (
            <li key={doc.id} className="row" style={{ flexWrap: "wrap" }}>
              <span>
                <Link href={`/documents/${doc.id}`}>{doc.title}</Link>
                <span className="tiny soft">
                  {" "}
                  · {doc.categoryLabel}
                  {doc.expiresOn ? ` · ${doc.expired ? "expiré depuis le" : "expire le"} ${day(doc.expiresOn)}` : ""}
                </span>
              </span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => void run(() => api(`${base}/${doc.id}`, { method: "DELETE" }))}
              >
                Délier<span className="sr"> {doc.title}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {candidates.length > 0 && (
        <form
          className="cluster"
          style={{ alignItems: "flex-end" }}
          aria-label="Relier un document au souhait"
          onSubmit={submitHandler(async (data, form) => {
            if (await run(() => api(base, { body: { documentId: text(data.get("documentId")) } }))) form.reset();
          })}
        >
          <label className="field">
            <span>Document à relier</span>
            <select className="select" name="documentId" required defaultValue="">
              <option value="">—</option>
              {candidates.map((doc) => (
                <option key={doc.id} value={doc.id}>
                  {doc.title} ({doc.categoryLabel})
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn" disabled={busy}>
            Relier le document
          </button>
        </form>
      )}
      <p className="tiny soft" style={{ margin: 0 }}>
        Un lien vers la fiche du document : son fichier reste dans Documents. Les documents de santé ne sont jamais proposés ici.
      </p>
      <Feedback error={error} notice="" code={errorCode} />
    </section>
  );
}
