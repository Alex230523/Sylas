"use client";

import { useEffect, useState } from "react";
import {
  ALLOWANCE_KINDS,
  ALLOWANCE_LABELS,
  DEFAULT_WITHHOLDING,
  PAYOUT_KINDS,
  PAYOUT_LABELS,
  type PayoutKind,
} from "@/domains/business/format";
import { PROJECT_STATUS_LABELS, PROJECT_STATUSES, type ProjectStatus } from "@/domains/business/project-arrange";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

const value = (data: FormData, name: string) => String(data.get(name) ?? "").trim();
const optional = (data: FormData, name: string) => value(data, name) || null;

/** Une journée défrayée : le montant proposé est le plafond journalier du régime. */
export function AllowanceForm({
  today,
  contextId,
  dailyCaps,
}: {
  today: string;
  contextId: string;
  dailyCaps: Record<string, number | null>;
}) {
  const { busy, error, notice, run } = useAction();
  const [kind, setKind] = useState<string>(ALLOWANCE_KINDS[0]);
  return (
    <form
      className="form-grid"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/business/allowances", {
              body: {
                kind: value(data, "kind"),
                day: value(data, "day"),
                amountEur: Number(value(data, "amountEur")),
                contextId,
                note: optional(data, "note"),
              },
            }),
          "Journée notée.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Régime</span>
        <select className="input select" name="kind" value={kind} onChange={(e) => setKind(e.target.value)}>
          {ALLOWANCE_KINDS.map((k) => (
            <option key={k} value={k}>
              {ALLOWANCE_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Jour</span>
        <input className="input" name="day" type="date" required defaultValue={today} />
      </label>
      <label className="field">
        <span>Montant (€)</span>
        <input
          key={kind}
          className="input"
          name="amountEur"
          type="number"
          min={0.01}
          max={1000}
          step={0.01}
          required
          defaultValue={dailyCaps[kind] ?? undefined}
        />
      </label>
      <label className="field">
        <span>Note (facultatif)</span>
        <input className="input" name="note" maxLength={200} />
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn" disabled={busy}>
          Noter la journée
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

/** Le plafond d'une année : à reprendre chaque 1er janvier, quand la loi l'indexe. */
export function CapForm({
  year,
  kind,
  yearlyCapEur,
  dailyCapEur,
  thresholds = [0.8, 0.95],
}: {
  year: number;
  kind: string;
  yearlyCapEur: number | null;
  dailyCapEur: number | null;
  /** Plan unique 31 : les deux seuils d'alerte du plafond (part du plafond). */
  thresholds?: readonly [number, number];
}) {
  const { busy, error, notice, run } = useAction();
  const label = ALLOWANCE_LABELS[kind as keyof typeof ALLOWANCE_LABELS] ?? kind;
  return (
    <form
      className="cluster"
      aria-label={`Plafond ${year} : ${label}`}
      onSubmit={submitHandler((data) =>
        run(
          () =>
            api("/api/business/allowance-caps", {
              method: "PUT",
              body: {
                year,
                kind,
                yearlyCapEur: Number(value(data, "yearly")),
                dailyCapEur: value(data, "daily") ? Number(value(data, "daily")) : null,
                source: value(data, "source"),
                warnRatio: Number(value(data, "warn")) / 100,
                criticalRatio: Number(value(data, "critical")) / 100,
              },
            }),
          "Plafond enregistré.",
        ),
      )}
    >
      <label className="field">
        <span>Plafond {year} (€)</span>
        <input className="input" name="yearly" type="number" min={1} step={0.01} required defaultValue={yearlyCapEur ?? undefined} />
      </label>
      <label className="field">
        <span>Par jour (€, facultatif)</span>
        <input className="input" name="daily" type="number" min={0.01} step={0.01} defaultValue={dailyCapEur ?? undefined} />
      </label>
      <label className="field">
        <span>Source</span>
        <input className="input" name="source" required maxLength={200} placeholder="Arrêté d'indexation, site du SPF…" />
      </label>
      <label className="field">
        <span>Première alerte (%)</span>
        <input
          className="input"
          name="warn"
          type="number"
          min={50}
          max={99}
          step={1}
          required
          defaultValue={Math.round(thresholds[0] * 100)}
        />
      </label>
      <label className="field">
        <span>Seconde alerte (%)</span>
        <input
          className="input"
          name="critical"
          type="number"
          min={51}
          max={100}
          step={1}
          required
          defaultValue={Math.round(thresholds[1] * 100)}
        />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Enregistrer le plafond
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Un sponsor (montant, versement) ou un subside (montant, prochaine démarche). */
export function FundingForm({
  contextId,
  kind,
  contacts,
}: {
  contextId: string;
  kind: "sponsor" | "subsidy";
  contacts: { id: string; name: string }[];
}) {
  const { busy, error, notice, run } = useAction();
  const sponsor = kind === "sponsor";
  return (
    <form
      className="form-grid"
      aria-label={sponsor ? "Ajouter un sponsor" : "Ajouter un subside"}
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/business/funding", {
              body: {
                contextId,
                kind,
                name: value(data, "name"),
                // Plan unique 32 : une promesse peut ne pas avoir de montant.
                amountEur: value(data, "amountEur") ? Number(value(data, "amountEur")) : null,
                stage: value(data, "stage") === "promised" ? "promised" : "granted",
                reportOn: optional(data, "reportOn"),
                renewalOn: optional(data, "renewalOn"),
                perYear: sponsor && data.get("perYear") === "on",
                payment: sponsor ? optional(data, "payment") : null,
                nextStep: sponsor ? null : optional(data, "nextStep"),
                nextOn: optional(data, "nextOn"),
                since: optional(data, "since"),
                endsOn: optional(data, "endsOn"),
                conditions: optional(data, "conditions"),
                contactItemId: optional(data, "contact"),
              },
            }),
          sponsor ? "Sponsor ajouté." : "Subside ajouté.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>{sponsor ? "Sponsor" : "Organisme"}</span>
        <input className="input" name="name" required maxLength={120} />
      </label>
      <label className="field">
        <span>Montant (€)</span>
        <input className="input" name="amountEur" type="number" min={0} step={0.01} />
      </label>
      <label className="field">
        <span>Où en est-on</span>
        <select className="input select" name="stage" defaultValue="granted">
          <option value="granted">Accordé</option>
          <option value="promised">Promis, pas encore confirmé</option>
        </select>
      </label>
      {sponsor ? (
        <>
          <label className="toggle">
            <input type="checkbox" name="perYear" defaultChecked />
            <span>Montant par an</span>
          </label>
          <label className="field">
            <span>Versement (« mars et septembre »)</span>
            <input className="input" name="payment" maxLength={120} />
          </label>
        </>
      ) : (
        <label className="field">
          <span>Prochaine démarche (« rapport », « nouvelle demande »)</span>
          <input className="input" name="nextStep" maxLength={200} />
        </label>
      )}
      <label className="field">
        <span>{sponsor ? "À rediscuter le" : "Pour le"}</span>
        <input className="input" name="nextOn" type="date" />
      </label>
      <label className="field">
        <span>Depuis</span>
        <input className="input" name="since" type="date" />
      </label>
      <label className="field">
        <span>Fin du contrat ou de la période</span>
        <input className="input" name="endsOn" type="date" />
      </label>
      <label className="field">
        <span>Rapport à rendre le</span>
        <input className="input" name="reportOn" type="date" />
      </label>
      <label className="field">
        <span>Renouvellement le</span>
        <input className="input" name="renewalOn" type="date" />
      </label>
      {contacts.length > 0 && (
        <label className="field">
          <span>Contact (fiche du CRM)</span>
          <select className="input select" name="contact" defaultValue="">
            <option value="">Aucun</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <label className="field" style={{ gridColumn: "1 / -1" }}>
        <span>Conditions (facultatif)</span>
        <input className="input" name="conditions" maxLength={1000} />
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn" disabled={busy}>
          {sponsor ? "Ajouter le sponsor" : "Ajouter le subside"}
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

/** Un versement reçu : le précompte habituel de sa nature est proposé. */
export function PayoutForm({ contextId, today }: { contextId: string; today: string }) {
  const { busy, error, notice, run } = useAction();
  const [kind, setKind] = useState<PayoutKind>("royalties");
  return (
    <form
      className="form-grid"
      aria-label="Noter un versement"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/business/payouts", {
              body: {
                contextId,
                kind: value(data, "kind"),
                paidOn: value(data, "paidOn"),
                grossEur: Number(value(data, "grossEur")),
                withholdingRate: Number(value(data, "withholding")) / 100,
                note: optional(data, "note"),
              },
            }),
          "Versement noté.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Nature</span>
        <select className="input select" name="kind" value={kind} onChange={(e) => setKind(e.target.value as PayoutKind)}>
          {PAYOUT_KINDS.map((k) => (
            <option key={k} value={k}>
              {PAYOUT_LABELS[k]}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Reçu le</span>
        <input className="input" name="paidOn" type="date" required defaultValue={today} />
      </label>
      <label className="field">
        <span>Montant brut (€)</span>
        <input className="input" name="grossEur" type="number" min={0.01} step={0.01} required />
      </label>
      <label className="field">
        <span>Précompte retenu (%)</span>
        <input
          key={kind}
          className="input"
          name="withholding"
          type="number"
          min={0}
          max={100}
          step={0.1}
          required
          defaultValue={DEFAULT_WITHHOLDING[kind] * 100}
        />
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn" disabled={busy}>
          Noter le versement
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}

/** Retirer une ligne (journée, sponsor, versement) après confirmation. */
export function RemoveButton({ path, label, question }: { path: string; label: string; question: string }) {
  const { busy, error, run } = useAction();
  return (
    <>
      <button
        type="button"
        className="btn small danger"
        disabled={busy}
        onClick={() => {
          if (window.confirm(question)) void run(() => api(path, { method: "DELETE" }));
        }}
      >
        Retirer<span className="sr"> {label}</span>
      </button>
      <Feedback error={error} />
    </>
  );
}

/**
 * Plan unique 28 : l'étoile et le statut d'un projet, dans sa fenêtre. Dans la fenêtre d'Aujourd'hui ou
 * de Projets, on ne relit pas la page (le routeur fermerait la fenêtre, plan unique 22) : l'état affiché
 * change tout de suite, la liste derrière se met à jour à la fermeture.
 */
export function ProjectSettingsControls({
  contextId,
  status: initialStatus,
  favorite: initialFavorite,
  asPage,
}: {
  contextId: string;
  status: ProjectStatus;
  favorite: boolean;
  asPage: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const [favorite, setFavorite] = useState(initialFavorite);
  const [status, setStatus] = useState(initialStatus);
  const save = async (patch: { favorite?: boolean; status?: ProjectStatus }, message: string) => {
    const ok = await run(() => api(`/api/projets/${encodeURIComponent(contextId)}`, { method: "PATCH", body: patch }), message, {
      refresh: asPage,
    });
    if (ok) {
      if (patch.favorite !== undefined) setFavorite(patch.favorite);
      if (patch.status !== undefined) setStatus(patch.status);
    }
  };
  return (
    <div className="cluster pw-settings">
      <button
        type="button"
        className="btn small"
        aria-pressed={favorite}
        disabled={busy}
        onClick={() => void save({ favorite: !favorite }, favorite ? "Retiré des favoris." : "Ajouté aux favoris.")}
      >
        {favorite ? "★ Favori" : "☆ Mettre en favori"}
      </button>
      <label className="field" style={{ margin: 0 }}>
        <span className="sr">Statut du projet</span>
        <select
          className="input select"
          value={status}
          disabled={busy}
          onChange={(e) => void save({ status: e.target.value as ProjectStatus }, "Statut enregistré.")}
        >
          {PROJECT_STATUSES.map((s) => (
            <option key={s} value={s}>
              {PROJECT_STATUS_LABELS[s]}
            </option>
          ))}
        </select>
      </label>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/**
 * Plan unique 29 : la fenêtre d'un projet note sa propre ouverture (la carte résume ensuite ce qui a
 * changé depuis), et, ouverte par une action de carte (`?action=`), amène le formulaire visé sous les
 * yeux, son premier champ prêt. Hors ligne, la visite n'est simplement pas notée.
 */
export function WindowOpened({ contextId, focusId }: { contextId: string; focusId: string | null }) {
  useEffect(() => {
    api(`/api/projets/${encodeURIComponent(contextId)}/vu`, { method: "POST", body: {} }).catch(() => undefined);
  }, [contextId]);
  useEffect(() => {
    if (!focusId) return;
    const target = document.getElementById(focusId);
    if (!target) return;
    target.scrollIntoView({ block: "center" });
    target.querySelector<HTMLElement>("input:not([type=hidden]), select, textarea")?.focus({ preventScroll: true });
  }, [focusId]);
  return null;
}

/**
 * Plan unique 31 : la description d'un projet (« ASBL · foot en fauteuil électrique · Bruxelles »).
 * SYLAS ne l'invente pas : sans description, la fenêtre propose de l'écrire. Elle passe par l'action
 * des réglages du projet ; l'événement ne dit que s'il y en a une.
 */
export function ProjectDescription({ contextId, description: initial }: { contextId: string; description: string | null }) {
  const { busy, error, notice, run } = useAction();
  const [description, setDescription] = useState(initial);
  const [editing, setEditing] = useState(false);
  if (!editing) {
    return (
      <p className="pw-desc">
        {description ? <span>{description}</span> : null}
        <button type="button" className="lnk-btn" onClick={() => setEditing(true)}>
          {description ? "Modifier la description" : "Ajouter une description"}
        </button>
        <Feedback error={error} notice={notice} />
      </p>
    );
  }
  return (
    <form
      className="cluster pw-desc-form"
      aria-label="Description du projet"
      onSubmit={submitHandler(async (data) => {
        const next = value(data, "description") || null;
        const ok = await run(
          () => api(`/api/projets/${encodeURIComponent(contextId)}`, { method: "PATCH", body: { description: next } }),
          "Description enregistrée.",
          // La fenêtre reste ouverte : relire la page la refermerait (plan unique 22). Le texte s'affiche tout de suite.
          { refresh: false },
        );
        if (ok) {
          setDescription(next);
          setEditing(false);
        }
      })}
    >
      <label className="field" style={{ flex: "1 1 240px" }}>
        <span>Description (160 caractères au plus)</span>
        <input className="input" name="description" maxLength={160} defaultValue={description ?? ""} autoFocus />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Enregistrer
      </button>
      <button type="button" className="btn small" onClick={() => setEditing(false)}>
        Annuler
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/**
 * Plan unique 33 : le dépôt GitHub suivi par un projet (« propriétaire/nom »). SYLAS ne fait que lire ce
 * que le connecteur GitHub a relevé ; rien n'est fusionné ni relancé d'ici.
 */
export function GithubRepoForm({ contextId, repo }: { contextId: string; repo: string | null }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="cluster"
      aria-label="Dépôt GitHub du projet"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api(`/api/projets/${encodeURIComponent(contextId)}`, {
              method: "PATCH",
              body: { githubRepo: value(data, "githubRepo") || null },
            }),
          "Dépôt enregistré : ses pull requests apparaîtront à la prochaine ouverture.",
          // Relire la page refermerait la fenêtre (plan unique 22).
          { refresh: false },
        );
      })}
    >
      <label className="field" style={{ flex: "1 1 220px" }}>
        <span>Dépôt suivi (propriétaire/nom)</span>
        <input
          className="input"
          name="githubRepo"
          maxLength={140}
          defaultValue={repo ?? ""}
          placeholder="exemple/application"
          pattern="[A-Za-z0-9_.\-]+/[A-Za-z0-9_.\-]+"
          spellCheck={false}
          autoCapitalize="off"
        />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Enregistrer
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/** Plan unique 32 : une tranche attendue d'un sponsor ou d'un subside. */
export function InstallmentForm({ fundingId, name }: { fundingId: string; name: string }) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      className="cluster"
      aria-label={`Ajouter une tranche : ${name}`}
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api(`/api/business/funding/${fundingId}/tranches`, {
              body: { dueOn: value(data, "dueOn"), amountEur: Number(value(data, "amountEur")) },
            }),
          "Tranche ajoutée.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Tranche attendue le</span>
        <input className="input" name="dueOn" type="date" required />
      </label>
      <label className="field">
        <span>Montant de la tranche (€)</span>
        <input className="input" name="amountEur" type="number" min={0.01} step={0.01} required />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Ajouter la tranche
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

/**
 * Plan unique 32 : reconnaître une rentrée du compte du club comme un versement de ce financement. Seules
 * les rentrées du compte du club pas encore rapprochées sont proposées ; le serveur refuse les autres.
 */
export function ReceiptLinkForm({
  fundingId,
  name,
  candidates,
}: {
  fundingId: string;
  name: string;
  candidates: { itemId: string; bookedOn: string; amountEur: number; payee: string | null }[];
}) {
  const { busy, error, notice, run } = useAction();
  if (!candidates.length) return <p className="tiny soft">Aucune rentrée du compte du club à rapprocher.</p>;
  const money = new Intl.NumberFormat("fr-BE", { style: "currency", currency: "EUR" });
  return (
    <form
      className="cluster"
      aria-label={`Rapprocher un versement : ${name}`}
      onSubmit={submitHandler((data) =>
        run(
          () => api(`/api/business/funding/${fundingId}/versements`, { body: { transactionItemId: value(data, "transaction") } }),
          "Versement rapproché.",
        ),
      )}
    >
      <label className="field" style={{ flex: "1 1 260px" }}>
        <span>Rentrée du compte du club</span>
        <select className="input select" name="transaction" required defaultValue="">
          <option value="" disabled>
            Choisir une rentrée
          </option>
          {candidates.map((c) => (
            <option key={c.itemId} value={c.itemId}>
              {c.bookedOn.split("-").reverse().join("/")} · {money.format(c.amountEur)} · {c.payee ?? "sans bénéficiaire"}
            </option>
          ))}
        </select>
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Rapprocher
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}
