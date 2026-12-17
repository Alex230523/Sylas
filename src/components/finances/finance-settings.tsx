"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Finances (lot 4, ADR 0026) : brancher Actual Budget en deux
 * temps (essayer le mot de passe, puis choisir les budgets à suivre et leur
 * entité), changer le mot de passe, l'entité d'un budget, la date du
 * consentement donné à la banque, et le classement par Claude.
 */
type ContextOption = { id: string; label: string };
type BudgetChoice = { syncId: string; name: string; encrypted: boolean; connectorId: string | null; contextId: string | null };

const fold = (text: string) =>
  text
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

/** Entité proposée pour un budget : celle dont le nom ressemble au sien (« Prêt » → pret). */
function guessContext(name: string, contexts: ContextOption[]): string {
  const target = fold(name);
  return contexts.find((c) => target.includes(fold(c.label)) || target.includes(c.id))?.id ?? "";
}

function ContextSelect({ name, contexts, value, label }: { name: string; contexts: ContextOption[]; value: string; label: string }) {
  return (
    <label className="field">
      <span>{label}</span>
      <select className="select" name={name} defaultValue={value}>
        <option value="">Aucune</option>
        {contexts.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function ActualConnectForm({ suggestedPublicUrl, contexts }: { suggestedPublicUrl: string; contexts: ContextOption[] }) {
  const { busy, error, notice, run, setNotice } = useAction();
  const [found, setFound] = useState<{ version: string | null; apiVersion: string; budgets: BudgetChoice[] } | null>(null);
  const [access, setAccess] = useState<{ serverUrl: string; publicUrl: string | null; password: string } | null>(null);

  if (!found || !access) {
    return (
      <form
        method="post"
        className="stack"
        onSubmit={submitHandler(async (data) => {
          const input = {
            serverUrl: String(data.get("serverUrl") ?? "").trim(),
            publicUrl: String(data.get("publicUrl") ?? "").trim() || null,
            password: String(data.get("password") ?? ""),
          };
          await run(async () => {
            const result = await api<{ version: string | null; apiVersion: string; budgets: BudgetChoice[] }>(
              "/api/finances/actual/essai",
              { body: { serverUrl: input.serverUrl, password: input.password } },
            );
            setAccess(input);
            setFound(result);
          });
        })}
      >
        <div className="form-grid">
          <label className="field">
            <span>Adresse d&apos;Actual sur le NAS</span>
            <input className="input mono" name="serverUrl" defaultValue="http://actual:5006" required />
          </label>
          <label className="field">
            <span>Adresse dans le navigateur</span>
            <input className="input mono" name="publicUrl" defaultValue={suggestedPublicUrl} />
          </label>
          <label className="field">
            <span>Mot de passe d&apos;Actual</span>
            <input className="input" type="password" name="password" required autoComplete="off" />
          </label>
        </div>
        <Feedback error={error} notice={notice} />
        <div>
          <button type="submit" className="btn primary" disabled={busy}>
            {busy ? "Essai du mot de passe…" : "Essayer et voir les budgets"}
          </button>
        </div>
      </form>
    );
  }

  const mismatch = found.version && found.version !== found.apiVersion;
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const budgets = found.budgets
          .filter((b) => data.get(`suivre-${b.syncId}`) === "on")
          .map((b) => ({
            syncId: b.syncId,
            contextId: String(data.get(`entite-${b.syncId}`) ?? "") || null,
            encryptionPassword: b.encrypted ? String(data.get(`chiffrement-${b.syncId}`) ?? "") || null : null,
          }));
        if (!budgets.length) {
          setNotice("Coche au moins un budget.");
          return;
        }
        const ok = await run(
          () => api("/api/finances/actual", { body: { ...access, budgets } }),
          "Budgets suivis : la première lecture démarre dans la minute.",
        );
        if (ok) {
          setFound(null);
          setAccess(null);
        }
      })}
    >
      <p className="tiny soft">
        Actual {found.version ?? "(version inconnue)"} répond. {found.budgets.length} budget{found.budgets.length > 1 ? "s" : ""} : coche
        ceux à suivre et choisis l&apos;entité de chacun.
      </p>
      {mismatch && (
        <p className="alert" data-tone="warning">
          SYLAS parle à Actual {found.apiVersion} : mets les deux à la même version (docs/runbooks/installer-actual-budget.md).
        </p>
      )}
      {found.budgets.length === 0 && <p className="tiny soft">Aucun budget : crée-les d&apos;abord dans Actual, puis réessaie.</p>}
      {found.budgets.map((b) => (
        <fieldset key={b.syncId} className="panel" style={{ padding: 12 }}>
          <legend className="tiny mono">{b.name}</legend>
          <div className="form-grid">
            <label className="toggle">
              <input type="checkbox" name={`suivre-${b.syncId}`} defaultChecked={!b.connectorId} /> Suivre ce budget
              {b.connectorId ? " (déjà suivi)" : ""}
            </label>
            <ContextSelect
              name={`entite-${b.syncId}`}
              contexts={contexts}
              value={b.contextId ?? guessContext(b.name, contexts)}
              label="Entité"
            />
            {b.encrypted && (
              <label className="field">
                <span>Mot de passe de chiffrement</span>
                <input className="input" type="password" name={`chiffrement-${b.syncId}`} autoComplete="off" />
              </label>
            )}
          </div>
        </fieldset>
      ))}
      <Feedback error={error} notice={notice} />
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy}>
          Suivre ces budgets
        </button>
        <button
          type="button"
          className="btn"
          onClick={() => {
            setFound(null);
            setAccess(null);
          }}
        >
          Recommencer
        </button>
      </div>
    </form>
  );
}

export function ActualPasswordForm() {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () => api("/api/finances/actual/mot-de-passe", { method: "PUT", body: { password: String(data.get("password") ?? "") } }),
          "Mot de passe essayé et enregistré : les budgets repartent.",
        );
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Nouveau mot de passe d&apos;Actual</span>
        <input className="input" type="password" name="password" required autoComplete="off" />
      </label>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn" disabled={busy}>
          Essayer et enregistrer
        </button>
      </div>
    </form>
  );
}

export function BudgetContextForm({
  connectorId,
  contexts,
  value,
}: {
  connectorId: string;
  contexts: ContextOption[];
  value: string | null;
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="cluster"
      style={{ alignItems: "flex-end" }}
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api(`/api/finances/budgets/${connectorId}`, {
              method: "PATCH",
              body: { contextId: String(data.get("entite") ?? "") || null },
            }),
          "Entité changée : les transactions du budget suivent.",
        );
      })}
    >
      <ContextSelect name="entite" contexts={contexts} value={value ?? ""} label="Entité" />
      <button type="submit" className="btn small" disabled={busy}>
        Changer
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export function ConsentForm({
  connectorId,
  remoteId,
  account,
  givenOn,
  days,
}: {
  connectorId: string;
  remoteId: string;
  account: string;
  givenOn: string | null;
  days: number;
}) {
  const { busy, error, notice, run } = useAction();
  return (
    <form
      method="post"
      className="cluster"
      style={{ alignItems: "flex-end" }}
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/finances/comptes", {
              method: "PATCH",
              body: {
                connectorId,
                remoteId,
                consentGivenOn: String(data.get("donne") ?? "") || null,
                consentDays: Number(data.get("jours") ?? 90),
              },
            }),
          "Noté : SYLAS préviendra 14 jours avant la fin.",
        );
      })}
    >
      <label className="field">
        <span>Accès donné le</span>
        <input className="input" type="date" name="donne" defaultValue={givenOn ?? ""} aria-label={`Accès donné le (${account})`} />
      </label>
      <label className="field">
        <span>Durée (jours)</span>
        <input className="input" type="number" name="jours" min={1} max={730} defaultValue={days} style={{ width: 96 }} />
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Noter<span className="sr"> pour {account}</span>
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export type FinanceSettingsData = {
  aiClassify: boolean;
  autoClassify: boolean;
  autoMinConfidence: number;
  autoMaxAmountCents: number;
  bankSyncHours: number;
};

export function FinanceSettingsForm({ settings }: { settings: FinanceSettingsData }) {
  const { busy, error, notice, run, setError } = useAction();
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data) => {
        const euros = Number(String(data.get("plafond") ?? "").replace(",", "."));
        if (!Number.isFinite(euros) || euros < 0) {
          setError("Plafond invalide : un montant en euros, 0 ou plus.");
          return;
        }
        await run(
          () =>
            api("/api/finances/reglages", {
              method: "PATCH",
              body: {
                aiClassify: data.get("claude") === "on",
                autoClassify: data.get("auto") === "on",
                autoMinConfidence: Number(data.get("seuil")),
                autoMaxAmountCents: Math.round(euros * 100),
                bankSyncHours: Number(data.get("banque")),
              },
            }),
          "Réglages enregistrés.",
        );
      })}
    >
      <label className="toggle">
        <input type="checkbox" name="claude" defaultChecked={settings.aiClassify} /> Claude propose une catégorie aux transactions à classer
      </label>
      <label className="toggle">
        <input type="checkbox" name="auto" defaultChecked={settings.autoClassify} /> Et la pose seul quand il est sûr (annulable)
      </label>
      <div className="form-grid">
        <label className="field">
          <span>Sûr à partir de</span>
          <select className="select" name="seuil" defaultValue={String(settings.autoMinConfidence)}>
            {[0.8, 0.85, 0.9, 0.95, 0.99].map((v) => (
              <option key={v} value={String(v)}>
                {Math.round(v * 100)} % de confiance
              </option>
            ))}
            {![0.8, 0.85, 0.9, 0.95, 0.99].includes(settings.autoMinConfidence) && (
              <option value={String(settings.autoMinConfidence)}>{Math.round(settings.autoMinConfidence * 100)} % de confiance</option>
            )}
          </select>
        </label>
        <label className="field">
          <span>Seul jusqu&apos;à (euros)</span>
          <input
            className="input mono"
            name="plafond"
            inputMode="decimal"
            defaultValue={String(settings.autoMaxAmountCents / 100).replace(".", ",")}
            required
          />
        </label>
        <label className="field">
          <span>Synchro bancaire demandée</span>
          <select className="select" name="banque" defaultValue={String(settings.bankSyncHours)}>
            <option value="0">Jamais (je la lance dans Actual)</option>
            {[4, 6, 8, 12, 24].map((h) => (
              <option key={h} value={String(h)}>
                Toutes les {h} heures
              </option>
            ))}
            {![0, 4, 6, 8, 12, 24].includes(settings.bankSyncHours) && (
              <option value={String(settings.bankSyncHours)}>Toutes les {settings.bankSyncHours} heures</option>
            )}
          </select>
        </label>
      </div>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
      </div>
    </form>
  );
}
