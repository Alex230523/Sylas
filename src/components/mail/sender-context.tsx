"use client";

import { DialogButton } from "../add-menu";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

type Option = { id: string; label: string };

/**
 * Relier un expéditeur à une casquette (17/12) : depuis un mail, son adresse
 * ou tout son domaine ; ses mails déjà là prennent la casquette, les suivants
 * aussi, avant toute proposition de l'IA.
 */
export function SenderContextForm({
  address,
  contexts,
  current,
  counts,
  shared,
}: {
  address: string;
  contexts: Option[];
  current: string | null;
  /** Ses mails déjà là, par portée : relier est rétroactif, le nombre se voit avant. */
  counts: { address: number; domain: number };
  /** Un domaine de messagerie grand public (gmail.com…) : l'écran prévient. */
  shared: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const domain = address.slice(address.lastIndexOf("@"));
  return (
    <form
      className="cluster"
      aria-label="Relier l'expéditeur à une casquette"
      onSubmit={submitHandler(async (data) => {
        const sender = data.get("scope") === "domain" ? domain : address;
        await run(async () => {
          const { updated } = await api<{ updated: number }>("/api/mail/expediteurs", {
            method: "PUT",
            body: { sender, contextId: String(data.get("contextId") ?? "") },
          });
          return updated;
        }, "Expéditeur relié : ses mails portent maintenant cette casquette.");
      })}
    >
      <label className="field">
        <span>Casquette de cet expéditeur</span>
        <select className="select" name="contextId" defaultValue={current ?? contexts[0]?.id} required>
          {contexts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Pour</span>
        <select className="select" name="scope" defaultValue="address">
          <option value="address">
            {address} ({counts.address} mail{counts.address > 1 ? "s" : ""})
          </option>
          <option value="domain">
            tout {domain} ({counts.domain} mail{counts.domain > 1 ? "s" : ""}
            {shared ? ", domaine partagé" : ""})
          </option>
        </select>
      </label>
      <button type="submit" className="btn small" disabled={busy}>
        Relier
      </button>
      <Feedback error={error} notice={notice} />
    </form>
  );
}

export type SenderLink = { sender: string; contextLabel: string; mails: number };

/** Réglages › Mails : les expéditeurs reliés, et en ajouter un à la main. */
export function SenderContextList({ links, contexts }: { links: SenderLink[]; contexts: Option[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      {links.length === 0 ? (
        <p className="empty">Aucun expéditeur relié. Depuis un mail, « Relier » range ses mails dans une casquette.</p>
      ) : (
        <ul className="facts-list">
          {links.map((l) => (
            <li key={l.sender}>
              <span className="fact-text">
                <span className="mono">{l.sender}</span>
                <span className="tiny soft">
                  {" "}
                  → {l.contextLabel} · {l.mails} mail{l.mails > 1 ? "s" : ""}
                </span>
              </span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                aria-label={`Délier ${l.sender}`}
                onClick={() =>
                  void run(() => api("/api/mail/expediteurs", { method: "DELETE", body: { sender: l.sender } }), "Expéditeur délié.")
                }
              >
                Délier
              </button>
            </li>
          ))}
        </ul>
      )}
      {/* Règle 8 des Réglages : la liste se lit, la saisie s'ouvre dans une fenêtre. */}
      <div className="cluster">
        <DialogButton label="Relier un expéditeur" title="Relier un expéditeur">
          <LinkSenderForm contexts={contexts} />
        </DialogButton>
      </div>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** Relier une adresse ou un domaine à la main, dans sa fenêtre : elle se ferme quand c'est enregistré. */
function LinkSenderForm({ contexts }: { contexts: Option[] }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className="stack">
      <form
        className="cluster"
        aria-label="Relier un expéditeur"
        onSubmit={submitHandler(async (data, form) => {
          const ok = await run(
            () =>
              api("/api/mail/expediteurs", {
                method: "PUT",
                body: { sender: String(data.get("sender") ?? ""), contextId: String(data.get("contextId") ?? "") },
              }),
            "Expéditeur relié.",
          );
          if (ok) form.reset();
        })}
      >
        <label className="field">
          <span>Adresse ou domaine</span>
          <input className="input" name="sender" required maxLength={320} placeholder="nom@club.example ou @club.example" />
        </label>
        <label className="field">
          <span>Casquette</span>
          <select className="select" name="contextId" required defaultValue={contexts[0]?.id}>
            {contexts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn small" disabled={busy}>
          Relier
        </button>
      </form>
      <Feedback error={error} notice={notice} />
    </div>
  );
}
