"use client";

import Link from "@/components/link";
import { useState } from "react";
import type { ExpenseCandidate } from "@/domains/finances/match";
import type { Gift } from "@/domains/crm/gifts";
import { formatDay, formatDayYear } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./relations.module.css";

/**
 * Cadeaux d'une personne (Communication V7, étape 10C) : idées, budget, achat, cadeau collectif et contributions. La
 * dépense se RELIE à une opération déjà relevée dans Finances ; rien n'y est créé.
 */
export type GiftView = Gift & { ownShare: { amountEur: number; basis: "expense" | "budget" } | null; summary: string };
const PATH = "/api/contacts/cadeaux";
const EUR = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });
const STATUS = { idea: "Idée", bought: "Acheté", given: "Offert" } as const;
const OCCASION = { birthday: "Anniversaire", christmas: "Noël", other: "Autre occasion" } as const;
const amount = (value: FormDataEntryValue | null) => {
  const text = String(value ?? "")
    .trim()
    .replace(",", ".");
  return text ? Number(text) : null;
};

function GiftForm({
  personId,
  gift,
  idea,
  busy,
  onSubmit,
}: {
  personId: string;
  gift?: GiftView;
  idea?: string;
  busy: boolean;
  onSubmit: (body: Record<string, unknown>) => Promise<boolean>;
}) {
  return (
    <form
      className={styles.form}
      aria-label={gift ? `Modifier ${gift.title}` : "Nouveau cadeau"}
      onSubmit={submitHandler(async (data, form) => {
        const ok = await onSubmit({
          personId,
          id: gift?.id ?? null,
          title: String(data.get("title")),
          occasion: String(data.get("occasion")),
          targetDate: String(data.get("targetDate") ?? "") || null,
          budgetEur: amount(data.get("budget")),
          shared: data.get("shared") === "on",
          note: String(data.get("note") ?? ""),
          fromIdea: idea ?? null,
        });
        if (ok && !gift) form.reset();
      })}
    >
      <div className="form-grid">
        <label className="field">
          <span>Cadeau</span>
          <input className="input" name="title" required maxLength={200} defaultValue={gift?.title ?? idea ?? ""} autoComplete="off" />
        </label>
        <label className="field">
          <span>Occasion</span>
          <select className="select" name="occasion" defaultValue={gift?.occasion ?? "birthday"}>
            {Object.entries(OCCASION).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Pour le (facultatif)</span>
          <input className="input" name="targetDate" type="date" defaultValue={gift?.targetDate ?? ""} />
        </label>
        <label className="field">
          <span>Budget prévu en euros (facultatif)</span>
          <input
            className="input"
            name="budget"
            inputMode="decimal"
            pattern="[0-9]+([.,][0-9]{1,2})?"
            defaultValue={gift?.budgetEur?.toString().replace(".", ",") ?? ""}
            autoComplete="off"
          />
        </label>
        <label className="field">
          <span>Note (facultatif)</span>
          <input className="input" name="note" maxLength={1000} defaultValue={gift?.note ?? ""} autoComplete="off" />
        </label>
      </div>
      <label className={styles.check}>
        <input type="checkbox" name="shared" defaultChecked={gift?.shared ?? false} /> Cadeau collectif
      </label>
      <div>
        <button type="submit" className="btn small primary" disabled={busy}>
          {gift ? "Enregistrer" : "Ajouter"}
        </button>
      </div>
    </form>
  );
}

function ExpensePicker({
  gift,
  busy,
  onPick,
}: {
  gift: GiftView;
  busy: boolean;
  onPick: (expenseId: string | null, done: string) => void;
}) {
  const [found, setFound] = useState<ExpenseCandidate[] | null>(null);
  const [error, setError] = useState("");
  if (gift.expense)
    return (
      <p className={styles.why}>
        Dépense reliée : <Link href={`/elements/${gift.expense.id}`}>{gift.expense.title}</Link>, {EUR.format(gift.expense.amountEur)} le{" "}
        {formatDayYear(gift.expense.bookedOn)}.{" "}
        <button type="button" className="btn small" disabled={busy} onClick={() => onPick(null, "Dépense déliée.")}>
          Délier<span className="sr"> la dépense de {gift.title}</span>
        </button>
      </p>
    );
  return (
    <div>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={async () => {
          setError("");
          try {
            setFound((await api<{ expenses: ExpenseCandidate[] }>(`${PATH}/${gift.id}/depense`)).expenses);
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        Relier une dépense<span className="sr"> à {gift.title}</span>
      </button>
      {error && <p role="alert">{error}</p>}
      {found && (
        <div role="status">
          {found.length === 0 ? (
            <p className={styles.why}>
              Aucune dépense relevée autour de cette date. SYLAS n&apos;en crée pas : relie-la quand elle arrivera.
            </p>
          ) : (
            <ul className={styles.sub} aria-label="Dépenses déjà relevées">
              {found.map((e) => (
                <li key={e.id}>
                  <span>
                    {e.title}
                    <span className={styles.why}>
                      {" "}
                      {EUR.format(e.amountEur)} · {formatDay(e.bookedOn)}
                      {e.exact ? " · montant exact" : ""}
                    </span>
                  </span>
                  <button type="button" className="btn small" disabled={busy} onClick={() => onPick(e.id, "Dépense reliée.")}>
                    Relier<span className="sr"> {e.title}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

function Contributions({
  gift,
  busy,
  call,
}: {
  gift: GiftView;
  busy: boolean;
  call: (path: string, options: { body?: unknown; method?: string }, done: string) => Promise<boolean>;
}) {
  const [copied, setCopied] = useState("");
  const save = (body: Record<string, unknown>, done: string) => call(`${PATH}/contributions`, { body: { giftId: gift.id, ...body } }, done);
  return (
    <details>
      <summary className={`tiny ${styles.summary}`}>
        Contributions ({gift.contributions.length})<span className="sr"> à {gift.title}</span>
      </summary>
      <div className="stack">
        {gift.contributions.length > 0 && (
          <ul className={styles.sub} aria-label={`Contributions à ${gift.title}`}>
            {gift.contributions.map((c) => (
              <li key={c.id}>
                <span>
                  {c.name}, {EUR.format(c.amountEur)}
                  <span className={styles.why}>
                    {" "}
                    {c.paid ? "reçue" : "promise"}
                    {c.private ? " · privée" : ""}
                  </span>
                </span>
                <span className="cluster">
                  <button
                    type="button"
                    className="btn small"
                    disabled={busy}
                    onClick={() =>
                      void save(
                        { id: c.id, name: c.name, amountEur: c.amountEur, private: c.private, paid: !c.paid },
                        c.paid ? "Notée promise." : "Notée reçue.",
                      )
                    }
                  >
                    {c.paid ? "Pas encore reçue" : "Reçue"}
                    <span className="sr"> : contribution de {c.name}</span>
                  </button>
                  <button
                    type="button"
                    className="btn small danger"
                    disabled={busy}
                    onClick={() => void call(`${PATH}/contributions/${c.id}`, { method: "DELETE" }, "Contribution retirée.")}
                  >
                    Retirer<span className="sr"> la contribution de {c.name}</span>
                  </button>
                </span>
              </li>
            ))}
          </ul>
        )}
        <form
          className={styles.form}
          aria-label={`Ajouter une contribution à ${gift.title}`}
          onSubmit={submitHandler(async (data, form) => {
            const ok = await save(
              {
                name: String(data.get("name")),
                amountEur: amount(data.get("amount")) ?? 0,
                paid: data.get("paid") === "on",
                private: data.get("private") === "on",
              },
              "Contribution notée.",
            );
            if (ok) form.reset();
          })}
        >
          <div className="form-grid">
            <label className="field">
              <span>De qui</span>
              <input className="input" name="name" required maxLength={120} autoComplete="off" />
            </label>
            <label className="field">
              <span>Montant en euros</span>
              <input className="input" name="amount" required inputMode="decimal" pattern="[0-9]+([.,][0-9]{1,2})?" autoComplete="off" />
            </label>
          </div>
          <div className="cluster">
            <label className={styles.check}>
              <input type="checkbox" name="paid" /> Déjà reçue
            </label>
            <label className={styles.check}>
              <input type="checkbox" name="private" /> Privée : jamais dans le récapitulatif
            </label>
          </div>
          <div>
            <button type="submit" className="btn small" disabled={busy}>
              Noter la contribution
            </button>
          </div>
        </form>
        <div>
          <p className="lbl tiny">Récapitulatif à partager (rien ne part)</p>
          <pre className={styles.share}>{gift.summary}</pre>
          <button
            type="button"
            className="btn small"
            onClick={() =>
              void navigator.clipboard.writeText(gift.summary).then(
                () => setCopied("Copié."),
                () => setCopied("Copie impossible : sélectionne le texte."),
              )
            }
          >
            Copier<span className="sr"> le récapitulatif de {gift.title}</span>
          </button>{" "}
          <span role="status" className="tiny">
            {copied}
          </span>
        </div>
      </div>
    </details>
  );
}

function GiftItem({ gift, financesOn }: { gift: GiftView; financesOn: boolean }) {
  const { busy, error, notice, run } = useAction();
  const call = (path: string, options: { body?: unknown; method?: string }, done: string) => run(() => api(path, options), done);
  const status = (next: Gift["status"], done: string) => void call(`${PATH}/${gift.id}`, { body: { status: next } }, done);
  return (
    <li className={styles.item}>
      <div className={styles.head}>
        <h3 className={styles.name}>{gift.title}</h3>
        <span className="chip">{STATUS[gift.status]}</span>
      </div>
      <dl className={styles.facts}>
        <div>
          <dt>Occasion</dt>
          <dd>
            {OCCASION[gift.occasion]}
            {gift.targetDate ? `, ${formatDayYear(gift.targetDate)}` : ""}
          </dd>
        </div>
        {gift.budgetEur !== null && (
          <div>
            <dt>Budget prévu</dt>
            <dd>{EUR.format(gift.budgetEur)}</dd>
          </div>
        )}
        {gift.shared && gift.ownShare && (
          <div>
            <dt>Ta part</dt>
            <dd>
              {EUR.format(gift.ownShare.amountEur)}
              {gift.ownShare.basis === "budget" ? " (sur le budget)" : ""}
            </dd>
          </div>
        )}
        {gift.givenOn && (
          <div>
            <dt>Offert le</dt>
            <dd>{formatDayYear(gift.givenOn)}</dd>
          </div>
        )}
      </dl>
      {gift.note && <p className={styles.why}>{gift.note}</p>}
      {financesOn && (
        <ExpensePicker
          gift={gift}
          busy={busy}
          onPick={(expenseId, done) => void call(`${PATH}/${gift.id}/depense`, { body: { expenseId } }, done)}
        />
      )}
      {gift.shared && <Contributions gift={gift} busy={busy} call={call} />}
      <div className="cluster">
        {gift.status === "idea" && (
          <button type="button" className="btn small primary" disabled={busy} onClick={() => status("bought", "Noté comme acheté.")}>
            Acheté<span className="sr"> : {gift.title}</span>
          </button>
        )}
        {gift.status !== "given" ? (
          <button type="button" className="btn small" disabled={busy} onClick={() => status("given", "Noté comme offert.")}>
            Offert<span className="sr"> : {gift.title}</span>
          </button>
        ) : (
          <button type="button" className="btn small" disabled={busy} onClick={() => status("bought", "Remis à « acheté ».")}>
            Pas encore offert<span className="sr"> : {gift.title}</span>
          </button>
        )}
        {gift.status === "bought" && (
          <button type="button" className="btn small" disabled={busy} onClick={() => status("idea", "Remis en idée.")}>
            Pas encore acheté<span className="sr"> : {gift.title}</span>
          </button>
        )}
        <button
          type="button"
          className="btn small danger"
          disabled={busy}
          onClick={() =>
            window.confirm(`Retirer « ${gift.title} » ? La dépense reliée reste dans Finances.`) &&
            void call(`${PATH}/${gift.id}`, { method: "DELETE" }, "")
          }
        >
          Retirer<span className="sr"> {gift.title}</span>
        </button>
      </div>
      <details>
        <summary className={`tiny ${styles.summary}`}>
          Modifier<span className="sr"> {gift.title}</span>
        </summary>
        <GiftForm personId={gift.personId} gift={gift} busy={busy} onSubmit={(body) => call(PATH, { body }, "Cadeau enregistré.")} />
      </details>
      <Feedback error={error} notice={notice} />
    </li>
  );
}

export function Gifts({
  personId,
  gifts,
  ideas,
  lead,
  defaultLead,
  financesOn,
}: {
  personId: string;
  gifts: GiftView[];
  /** Les lignes du champ « Idées cadeaux » de la fiche, pas encore suivies. */
  ideas: string[];
  lead: number | null;
  defaultLead: number;
  financesOn: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const save = (body: Record<string, unknown>) => run(() => api(PATH, { body }), "Cadeau noté.");
  return (
    <div className="stack">
      {gifts.length > 0 ? (
        <ul className={styles.list} aria-label="Cadeaux">
          {gifts.map((g) => (
            <GiftItem key={g.id} gift={g} financesOn={financesOn} />
          ))}
        </ul>
      ) : (
        <p className="empty">Aucun cadeau suivi.</p>
      )}
      {ideas.length > 0 && (
        <section aria-labelledby="idees-notees">
          <h3 id="idees-notees" className="lbl tiny">
            Idées notées sur la fiche
          </h3>
          <ul className={styles.sub}>
            {ideas.map((idea, i) => (
              <li key={`${i}-${idea}`}>
                <span>{idea}</span>
                <button
                  type="button"
                  className="btn small"
                  disabled={busy}
                  onClick={() => void save({ personId, title: idea.slice(0, 200), fromIdea: idea })}
                >
                  Suivre ce cadeau<span className="sr"> : {idea}</span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
      <details>
        <summary className={`tiny ${styles.summary}`}>Ajouter un cadeau</summary>
        <GiftForm personId={personId} busy={busy} onSubmit={save} />
      </details>
      <form
        className="cluster"
        aria-label="Délai de préparation"
        onSubmit={submitHandler((data) => {
          const value = String(data.get("days"));
          return run(() => api(`${PATH}/delai`, { body: { personId, days: value === "" ? null : Number(value) } }), "Délai enregistré.");
        })}
      >
        <label className="field">
          <span>Me rappeler le cadeau d&apos;anniversaire</span>
          <select key={String(lead)} className="select" name="days" defaultValue={lead ?? ""}>
            <option value="">{defaultLead} jours avant (habituel)</option>
            {[...new Set([7, 14, 30, 45, 60, 90, ...(lead ? [lead] : [])])]
              .sort((a, b) => a - b)
              .map((d) => (
                <option key={d} value={d}>
                  {d} jours avant
                </option>
              ))}
            <option value={0}>Jamais</option>
          </select>
        </label>
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer<span className="sr"> le délai</span>
        </button>
      </form>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
