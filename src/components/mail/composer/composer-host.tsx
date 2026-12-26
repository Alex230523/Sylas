"use client";

import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { api } from "../../use-api";
import type { ComposeContext, ComposeInitial, SaveState } from "./composer-window";
import { formatRecipients } from "./recipients";

/**
 * La fenêtre de rédaction (éditeur, contrôles avant envoi, schémas) pèse environ 170 Ko et ne sert que lorsqu'on
 * écrit un mail : elle se charge à la première ouverture, pas sur chaque page (audit de vitesse du 25/12/2026).
 */
const ComposerWindow = dynamic(() => import("./composer-window").then((m) => m.ComposerWindow), { ssr: false });

/**
 * L'hôte des fenêtres de rédaction (Communication V7, M11), posé une fois dans la coquille des pages privées : les
 * brouillons ouverts survivent à un changement de module et à un rechargement (leurs identifiants sont gardés dans le
 * navigateur, leur contenu sur le serveur). Une seule fenêtre au premier plan ; les autres deviennent des onglets en
 * bas à droite, regroupés au-delà de trois. Une fenêtre s'ouvre par l'événement `sylas:compose` (avec ou sans
 * identifiant de brouillon) : le bouton « Nouveau mail », la reprise d'un brouillon.
 */
type Entry = { key: string; id: string | null; subject: string; state: SaveState; initial: ComposeInitial | null };
const STORAGE = "sylas.redaction.ouvertes";
const MAX_TABS = 3;

type ComposeRequest = { id: string | null; reload?: boolean; from?: { mailItemId: string; mode: "reply" | "reply_all" | "forward" } };

export function openComposer(id?: string, options: { reload?: boolean } = {}) {
  window.dispatchEvent(new CustomEvent<ComposeRequest>("sylas:compose", { detail: { id: id ?? null, ...options } }));
}

/** Répondre, répondre à tous ou transférer un mail dans la fenêtre de rédaction (07B). */
export function openReply(mailItemId: string, mode: "reply" | "reply_all" | "forward", options: { reload?: boolean } = {}) {
  window.dispatchEvent(new CustomEvent<ComposeRequest>("sylas:compose", { detail: { id: null, from: { mailItemId, mode }, ...options } }));
}

type CompositionView = {
  id: string;
  kind: "new" | "reply" | "forward";
  followUp: boolean;
  original: { quote: string; text: string; attachments: number } | null;
  attachments: ComposeInitial["attachments"];
  attachmentLimit: string;
  signature: ComposeInitial["signature"];
  revision: number;
  connectorId: string;
  to: { name: string | null; address: string }[];
  cc: { name: string | null; address: string }[];
  bcc: { name: string | null; address: string }[];
  subject: string;
  document: ComposeInitial["document"];
  contextId: string | null;
  status: string;
};

const initialOf = (c: CompositionView): ComposeInitial => ({
  id: c.id,
  revision: c.revision,
  connectorId: c.connectorId,
  to: formatRecipients(c.to),
  cc: formatRecipients(c.cc),
  bcc: formatRecipients(c.bcc),
  subject: c.subject,
  document: c.document,
  contextId: c.contextId,
  kind: c.kind,
  followUp: c.followUp,
  original: c.original ? { quote: c.original.quote, text: c.original.text, attachments: c.original.attachments } : null,
  attachments: c.attachments,
  attachmentLimit: c.attachmentLimit,
  signature: c.signature,
});

function readStored(): { key: string; id: string }[] {
  try {
    const raw = JSON.parse(window.localStorage.getItem(STORAGE) ?? "[]") as unknown;
    return Array.isArray(raw)
      ? raw.filter((e): e is { key: string; id: string } => typeof e?.id === "string" && typeof e?.key === "string")
      : [];
  } catch {
    return [];
  }
}

export function ComposerHost() {
  const [entries, setEntries] = useState<Entry[]>([]);
  const [active, setActive] = useState<string | null>(null);
  const [maximized, setMaximized] = useState(false);
  const [ctx, setCtx] = useState<ComposeContext | null>(null);
  const [notice, setNotice] = useState("");

  const loadCtx = () =>
    ctx
      ? Promise.resolve(ctx)
      : api<ComposeContext>("/api/mails/redaction").then((c) => {
          setCtx(c);
          return c;
        });

  const load = async (key: string, id: string | null, c: ComposeContext, from?: ComposeRequest["from"]) => {
    let initial: ComposeInitial;
    if (from) {
      const { composition } = await api<{ composition: CompositionView }>("/api/mails/redaction/depuis", { body: from });
      initial = initialOf(composition);
    } else if (id) {
      const { composition } = await api<{ composition: CompositionView }>(`/api/mails/redaction/${id}`);
      if (composition.status !== "draft" && composition.status !== "failed") throw new Error("déjà parti");
      initial = initialOf(composition);
    } else {
      const account = c.accounts[0];
      if (!account) throw new Error("aucun compte");
      // Chargé ici, avec la fenêtre : ce module tire les schémas de validation.
      const { DOC_VERSION } = await import("@/domains/mail/compose-doc");
      initial = {
        id: null,
        revision: 0,
        connectorId: account.id,
        to: "",
        cc: "",
        bcc: "",
        subject: "",
        document: { v: DOC_VERSION, blocks: [{ id: "p-1", type: "paragraph", runs: [] }] },
        contextId: account.contextId && c.projects.some((p) => p.id === account.contextId) ? account.contextId : null,
        kind: "new",
        followUp: false,
        original: null,
        attachments: [],
        attachmentLimit: "",
        signature: { choice: "auto", signatureId: null, body: null, runs: null, logo: null, edited: false, reason: null },
      };
    }
    setEntries((list) => list.map((e) => (e.key === key ? { ...e, id: initial.id, initial, subject: initial.subject } : e)));
    return initial.id;
  };

  const open = async (request: ComposeRequest) => {
    const { id, from, reload } = request;
    const existing = id ? entries.find((e) => e.id === id) : null;
    // Une fenêtre déjà ouverte sur ce brouillon : la remettre au premier plan, ou la recharger (texte proposé par l'IA).
    if (existing && !reload) return setActive(existing.key);
    const key = `w-${Math.random().toString(36).slice(2, 9)}`;
    setEntries((list) => [
      ...list.filter((e) => e.key !== existing?.key),
      { key, id, subject: "", state: id ? "saved" : "idle", initial: null },
    ]);
    setActive(key);
    try {
      const c = await loadCtx();
      // Une réponse ou un transfert partent du compte qui a reçu le mail, même s'il n'est plus relevé.
      if (!c.accounts.length && !from && !id) {
        setNotice("Branche d'abord un compte de mail pour écrire un mail.");
        setEntries((list) => list.filter((e) => e.key !== key));
        return;
      }
      const loaded = await load(key, id, c, from);
      // Une réponse déjà ouverte dans une autre fenêtre : une seule fenêtre par brouillon.
      setEntries((list) => {
        const twin = list.find((e) => e.key !== key && e.id && e.id === loaded);
        return twin ? list.filter((e) => e.key !== twin.key) : list;
      });
    } catch (error) {
      setEntries((list) => list.filter((e) => e.key !== key));
      setNotice(
        error instanceof Error && from && error.message
          ? error.message
          : id
            ? "Ce brouillon n'est plus disponible."
            : "La fenêtre de rédaction n'a pas pu s'ouvrir.",
      );
    }
  };

  // Les brouillons ouverts avant un rechargement reviennent, réduits.
  useEffect(() => {
    const stored = readStored();
    if (!stored.length) return;
    void api<ComposeContext>("/api/mails/redaction")
      .then(async (c) => {
        setCtx(c);
        setEntries(stored.map((s) => ({ key: s.key, id: s.id, subject: "", state: "saved", initial: null })));
        for (const s of stored) await load(s.key, s.id, c).catch(() => setEntries((list) => list.filter((e) => e.key !== s.key)));
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    const handler = (e: Event) => void open((e as CustomEvent<ComposeRequest>).detail ?? { id: null });
    window.addEventListener("sylas:compose", handler);
    return () => window.removeEventListener("sylas:compose", handler);
  });

  // Seuls les brouillons déjà enregistrés se retrouvent après un rechargement.
  useEffect(() => {
    try {
      window.localStorage.setItem(STORAGE, JSON.stringify(entries.filter((e) => e.id).map((e) => ({ key: e.key, id: e.id }))));
    } catch {
      // Stockage indisponible (navigation privée) : les brouillons restent sur le serveur.
    }
  }, [entries]);

  const remove = (key: string, text = "") => {
    setEntries((list) => list.filter((e) => e.key !== key));
    if (active === key) setActive(null);
    setMaximized(false);
    if (text) setNotice(text);
  };

  const tabs = entries.filter((e) => e.key !== active);
  const shown = tabs.slice(-MAX_TABS);
  const grouped = tabs.slice(0, Math.max(0, tabs.length - MAX_TABS));
  const tabLabel = (e: Entry) =>
    `${e.subject.trim() || (e.initial?.kind === "reply" ? "Réponse" : e.initial?.kind === "forward" ? "Transfert" : "Nouveau mail")}${e.state === "error" || e.state === "conflict" ? " (à vérifier)" : ""}`;

  return (
    <>
      <p className="sr" role="status">
        {notice}
      </p>
      {notice && (
        <div className="composer-toast" role="presentation">
          <span>{notice}</span>
          <button type="button" className="btn small" onClick={() => setNotice("")}>
            OK
          </button>
        </div>
      )}
      {/* Toutes les fenêtres restent montées : réduire puis rouvrir ne perd ni saisie, ni position, ni révision. */}
      {ctx &&
        entries
          .filter((e) => e.initial)
          .map((e) => (
            <div key={e.key} hidden={e.key !== active}>
              <ComposerWindow
                initial={e.initial!}
                ctx={ctx}
                maximized={maximized && e.key === active}
                onToggleMaximize={() => setMaximized((m) => !m)}
                onMinimize={() => {
                  setActive(null);
                  setMaximized(false);
                }}
                onClose={() => remove(e.key)}
                onSaved={(id, subject, state) =>
                  setEntries((list) => list.map((x) => (x.key === e.key ? { ...x, id, subject, state } : x)))
                }
                onSent={() => {
                  remove(e.key, "Mail placé dans la boîte d'envoi : il part au prochain passage du compte.");
                  // Les écrans qui montrent l'état d'une réponse (page du mail) se mettent à jour.
                  window.dispatchEvent(new CustomEvent("sylas:compose-sent"));
                }}
                onDiscarded={() => remove(e.key, "Brouillon supprimé.")}
              />
            </div>
          ))}
      {tabs.length > 0 && (
        <nav className="composer-tabs" aria-label="Brouillons ouverts">
          {grouped.length > 0 && (
            <details className="composer-more">
              <summary className="btn small">+{grouped.length}</summary>
              <ul>
                {grouped.map((e) => (
                  <li key={e.key}>
                    <button type="button" className="btn small" onClick={() => setActive(e.key)}>
                      {tabLabel(e)}
                    </button>
                  </li>
                ))}
              </ul>
            </details>
          )}
          {shown.map((e) => (
            <button key={e.key} type="button" className="composer-tab" data-state={e.state} onClick={() => setActive(e.key)}>
              <span className="truncate">{tabLabel(e)}</span>
              <span className="sr"> — rouvrir le brouillon</span>
            </button>
          ))}
        </nav>
      )}
    </>
  );
}

/** Le bouton « Nouveau mail » (+) : ouvre une fenêtre de rédaction vide. */
export function NewMailButton() {
  return (
    <button type="button" className="btn small primary" onClick={() => openComposer()}>
      <span aria-hidden="true">+</span> Nouveau mail
    </button>
  );
}

/** « Reprendre » un brouillon depuis une liste. */
export function ResumeDraftButton({ id, label }: { id: string; label: string }) {
  return (
    <button type="button" className="btn small" onClick={() => openComposer(id)}>
      Reprendre<span className="sr"> le brouillon « {label} »</span>
    </button>
  );
}
