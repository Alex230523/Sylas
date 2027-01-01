"use client";

import { DialogButton } from "../add-menu";
import { Ago } from "../ago";
import { useState } from "react";
import { submitHandler } from "../forms";
import { PROVIDER_NAMES } from "@/lib/oauth-hosts";
import { Feedback, LeaveFallback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Réglages › Mails : applications OAuth (Google Cloud, Microsoft Entra),
 * branchement d'une boîte (redirection vers Google ou Microsoft), réglages
 * de chaque boîte. Aucun secret n'est jamais réaffiché.
 */
export type OAuthAppView = {
  provider: "google" | "microsoft";
  label: string;
  configured: boolean;
  clientId: string | null;
  secretHint: string | null;
  secretExpiresOn: string | null;
};
export type MailAccountView = {
  id: string;
  label: string;
  provider: "google" | "microsoft";
  address: string;
  contextId: string | null;
  enabled: boolean;
  status: "never" | "ok" | "error" | "needs_auth";
  lastSuccessAt: string | null;
  lastError: string | null;
  triage: boolean;
  archiveSinceMonths: number | null;
  messages: number;
};
type Context = { id: string; label: string };

export function OAuthAppForm({ app }: { app: OAuthAppView }) {
  const { busy, error, errorCode, notice, run } = useAction();
  // Bornes du sélecteur de date (le serveur vérifie aussi) : aujourd'hui, et 3 ans au plus.
  const today = new Date().toISOString().slice(0, 10);
  const latestExpiry = `${Number(today.slice(0, 4)) + 3}${today.slice(4)}`;
  return (
    <form
      method="post"
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const ok = await run(
          () =>
            api("/api/mail/oauth-apps", {
              method: "PUT",
              body: {
                provider: app.provider,
                clientId: String(data.get("clientId") ?? ""),
                clientSecret: String(data.get("clientSecret") ?? ""),
                secretExpiresOn: String(data.get("secretExpiresOn") ?? "") || null,
              },
            }),
          "Application enregistrée.",
        );
        if (ok) (form.elements.namedItem("clientSecret") as HTMLInputElement).value = "";
      })}
    >
      <p className="tiny soft">
        {app.configured
          ? `Enregistrée (secret …${app.secretHint})${app.secretExpiresOn ? `, secret valable jusqu'au ${app.secretExpiresOn}` : ""}.`
          : "Pas encore enregistrée."}
      </p>
      <label className="field">
        <span>Identifiant client</span>
        <input
          className="input"
          name="clientId"
          required
          minLength={8}
          maxLength={300}
          defaultValue={app.clientId ?? ""}
          autoComplete="off"
        />
      </label>
      <label className="field">
        <span>Secret client {app.configured && "(vide : le secret enregistré est gardé)"}</span>
        <input
          className="input"
          name="clientSecret"
          type="password"
          required={!app.configured}
          minLength={8}
          maxLength={500}
          autoComplete="off"
        />
      </label>
      {app.provider === "microsoft" && (
        <label className="field">
          <span>Fin de validité du secret (rappel 30 jours avant)</span>
          <input
            className="input"
            name="secretExpiresOn"
            type="date"
            min={today}
            max={latestExpiry}
            defaultValue={app.secretExpiresOn ?? ""}
          />
        </label>
      )}
      <div className="cluster">
        <button type="submit" className="btn" disabled={busy}>
          Enregistrer {app.label}
        </button>
        <Feedback error={error} notice={notice} code={errorCode} />
      </div>
    </form>
  );
}

export function ConnectMailbox({ ready, contexts }: { ready: { google: boolean; microsoft: boolean }; contexts: Context[] }) {
  const { busy, error, errorCode, leave, leavingTo } = useAction();
  const [provider, setProvider] = useState<"google" | "microsoft">(ready.google ? "google" : "microsoft");
  return (
    <form
      method="post"
      className="form-grid mail-connect"
      onSubmit={submitHandler(async (data) => {
        // Le fournisseur attendu est celui choisi : une adresse vers l'autre est refusée.
        const chosen = String(data.get("provider")) === "microsoft" ? "microsoft" : "google";
        await leave(chosen, async () => {
          const { authorizeUrl } = await api<{ authorizeUrl: string }>("/api/mail/accounts", {
            body: {
              provider: String(data.get("provider")),
              label: String(data.get("label") ?? ""),
              contextId: String(data.get("contextId") ?? "") || null,
            },
          });
          return authorizeUrl;
        });
      })}
    >
      <label className="field">
        <span>Fournisseur</span>
        <select
          className="select"
          name="provider"
          value={provider}
          onChange={(event) => setProvider(event.target.value as "google" | "microsoft")}
        >
          <option value="google" disabled={!ready.google}>
            Gmail ou Google Workspace
          </option>
          <option value="microsoft" disabled={!ready.microsoft}>
            Outlook.com
          </option>
        </select>
      </label>
      <label className="field">
        <span>Nom de la boîte</span>
        <input
          className="input"
          name="label"
          required
          maxLength={80}
          placeholder={provider === "google" ? "Gmail du club" : "Outlook personnel"}
        />
      </label>
      <label className="field">
        <span>Contexte par défaut</span>
        <select className="select" name="contextId" defaultValue="">
          <option value="">Aucun</option>
          {contexts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn primary" disabled={busy || (!ready.google && !ready.microsoft)}>
          {busy ? "Ouverture de la page du fournisseur…" : provider === "google" ? "Brancher Gmail" : "Brancher Outlook"}
        </button>
        {!ready.google && !ready.microsoft && (
          <span className="tiny soft">Enregistre d&apos;abord l&apos;application Google ou Microsoft, dans « Avancé ».</span>
        )}
        <Feedback error={error} code={errorCode} />
        <LeaveFallback url={leavingTo} provider={PROVIDER_NAMES[provider]} />
      </div>
    </form>
  );
}

const STATUS: Record<MailAccountView["status"], string> = {
  never: "Jamais lue",
  ok: "À jour",
  error: "En erreur",
  needs_auth: "À réautoriser",
};

/**
 * Une boîte branchée : son état et ses réglages en deux lignes, puis « Modifier » qui ouvre le formulaire dans une
 * fenêtre (règle 8 des Réglages, 01/01/2027 : une page de réglage montre, elle n'étale pas ses formulaires).
 * « Réautoriser » reste sur la ligne : c'est le geste attendu quand la boîte le demande, pas un réglage à chercher.
 */
export function MailAccountCard({ account, contexts }: { account: MailAccountView; contexts: Context[] }) {
  const { busy, error, errorCode, leave, leavingTo } = useAction();
  const context = contexts.find((c) => c.id === account.contextId)?.label ?? null;
  return (
    <div className="stack mail-account" style={{ gap: 8 }}>
      <p>
        <strong>{account.label}</strong> <span className="mono tiny muted">{account.address}</span>
      </p>
      <p className="tiny soft">
        {STATUS[account.status]} · lue <Ago date={account.lastSuccessAt} /> · {account.messages} mail(s) dans SYLAS
        {account.enabled ? "" : " · débranchée"}
      </p>
      <p className="tiny soft">
        Contexte : {context ?? "aucun"} · tri par l&apos;IA {account.triage ? "activé" : "coupé"} · archive importée :{" "}
        {account.archiveSinceMonths ? `${account.archiveSinceMonths} mois` : "tout"}
      </p>
      {account.lastError && (
        <p role="status" className="alert" data-tone="warning">
          {account.provider === "google" && account.lastError === "Gmail indisponible (HTTP 403)"
            ? "Gmail limite temporairement les requêtes (403). Laisse la boîte branchée. SYLAS réessaiera lors de la prochaine synchronisation."
            : account.lastError}
        </p>
      )}
      <div className="cluster">
        <DialogButton
          label="Modifier"
          hidden={` : ${account.label}`}
          title={`Modifier « ${account.label} »`}
          subtitle={account.address}
          wide
        >
          <MailAccountForm account={account} contexts={contexts} />
        </DialogButton>
        {(account.status === "needs_auth" || !account.enabled) && (
          <button
            type="button"
            className="btn small primary"
            disabled={busy}
            onClick={() =>
              void leave(account.provider, async () => {
                const { authorizeUrl } = await api<{ authorizeUrl: string }>("/api/mail/accounts", {
                  body: { provider: account.provider, label: account.label, contextId: account.contextId, connectorId: account.id },
                });
                return authorizeUrl;
              })
            }
          >
            Réautoriser<span className="sr"> : {account.label}</span>
          </button>
        )}
        <Feedback error={error} code={errorCode} />
        <LeaveFallback url={leavingTo} provider={PROVIDER_NAMES[account.provider]} />
      </div>
    </div>
  );
}

/** Le formulaire d'une boîte, dans sa fenêtre : la fenêtre se ferme quand l'enregistrement ou le débranchement a réussi. */
function MailAccountForm({ account, contexts }: { account: MailAccountView; contexts: Context[] }) {
  const { busy, error, errorCode, notice, run } = useAction();
  return (
    <form
      method="post"
      className="form-grid mail-config"
      onSubmit={submitHandler(async (data) => {
        const months = String(data.get("archiveSinceMonths") ?? "");
        await run(
          () =>
            api(`/api/mail/accounts/${account.id}`, {
              method: "PATCH",
              body: {
                label: String(data.get("label") ?? ""),
                contextId: String(data.get("contextId") ?? "") || null,
                triage: data.get("triage") === "on",
                archiveSinceMonths: months ? Number(months) : null,
              },
            }),
          "Boîte mise à jour.",
        );
      })}
    >
      <label className="field">
        <span>Nom</span>
        <input className="input" name="label" required maxLength={80} defaultValue={account.label} />
      </label>
      <label className="field">
        <span>Contexte par défaut</span>
        <select className="select" name="contextId" defaultValue={account.contextId ?? ""}>
          <option value="">Aucun</option>
          {contexts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Archive importée (mois)</span>
        <input
          className="input"
          name="archiveSinceMonths"
          placeholder="Vide = tout"
          type="number"
          min={1}
          max={600}
          defaultValue={account.archiveSinceMonths ?? ""}
        />
      </label>
      <label className="toggle">
        <input type="checkbox" name="triage" defaultChecked={account.triage} />
        <span>Tri des nouveaux mails par l&apos;IA</span>
      </label>
      <div className="cluster" style={{ gridColumn: "1 / -1" }}>
        <button type="submit" className="btn primary" disabled={busy}>
          Enregistrer
        </button>
        {account.enabled && (
          <button
            type="button"
            className="btn danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Débrancher « ${account.label} » ? Les mails déjà importés restent dans SYLAS.`)) {
                void run(() => api(`/api/mail/accounts/${account.id}`, { method: "DELETE" }), "Boîte débranchée.");
              }
            }}
          >
            Débrancher
          </button>
        )}
        <Feedback error={error} notice={notice} code={errorCode} />
      </div>
    </form>
  );
}
