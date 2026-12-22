"use client";

import { useEffect, useState } from "react";
import { DOC_VERSION } from "@/domains/mail/compose-doc";
import { api } from "../../use-api";
import { ComposerWindow, formatRecipients, type ComposeContext, type ComposeInitial, type SaveState } from "./composer-window";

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

export function openComposer(id?: string) {
  window.dispatchEvent(new CustomEvent("sylas:compose", { detail: { id: id ?? null } }));
}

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

  const load = async (key: string, id: string | null, c: ComposeContext) => {
    let initial: ComposeInitial;
    if (id) {
      const { composition } = await api<{
        composition: {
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
      }>(`/api/mails/redaction/${id}`);
      if (composition.status !== "draft" && composition.status !== "failed") throw new Error("déjà parti");
      initial = {
        id,
        revision: composition.revision,
        connectorId: composition.connectorId,
        to: formatRecipients(composition.to),
        cc: formatRecipients(composition.cc),
        bcc: formatRecipients(composition.bcc),
        subject: composition.subject,
        document: composition.document,
        contextId: composition.contextId,
      };
    } else {
      const account = c.accounts[0];
      if (!account) throw new Error("aucun compte");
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
      };
    }
    setEntries((list) => list.map((e) => (e.key === key ? { ...e, initial, subject: initial.subject } : e)));
  };

  const open = async (id: string | null) => {
    const existing = id ? entries.find((e) => e.id === id) : null;
    if (existing) return setActive(existing.key);
    const key = `w-${Math.random().toString(36).slice(2, 9)}`;
    setEntries((list) => [...list, { key, id, subject: "", state: id ? "saved" : "idle", initial: null }]);
    setActive(key);
    try {
      const c = await loadCtx();
      if (!c.accounts.length) {
        setNotice("Branche d'abord un compte de mail pour écrire un nouveau mail.");
        setEntries((list) => list.filter((e) => e.key !== key));
        return;
      }
      await load(key, id, c);
    } catch {
      setEntries((list) => list.filter((e) => e.key !== key));
      setNotice(id ? "Ce brouillon n'est plus disponible." : "La fenêtre de rédaction n'a pas pu s'ouvrir.");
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
    const handler = (e: Event) => void open((e as CustomEvent<{ id: string | null }>).detail?.id ?? null);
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
    `${e.subject.trim() || "Nouveau mail"}${e.state === "error" || e.state === "conflict" ? " (à vérifier)" : ""}`;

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
                onSent={() => remove(e.key, "Mail placé dans la boîte d'envoi : il part au prochain passage du compte.")}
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
