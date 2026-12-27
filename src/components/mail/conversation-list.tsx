"use client";

import Link from "@/components/link";
import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent, type PointerEvent } from "react";
import { createPortal } from "react-dom";
import { Avatar, Empty, Tag } from "../hud";
import { formatDue } from "../format";
import { FicheButton } from "../today/fiche-dialog";
import { useAction } from "../use-action";
import { api } from "../use-api";
import { useInstant } from "../use-instant";
import { SenderToolDialog, type ClassifyTargets, type SenderToolKind } from "./sender-tools";
import { SnoozeDialog, type SnoozeChoiceView } from "./snooze-dialog";

/**
 * La liste des Mails, une ligne par conversation (V7 M6) : portrait, expéditeur (le destinataire dans Envoyés),
 * repère non lu et heure ; objet et nombre de messages ; extrait nettoyé ou résumé de l'IA ; projet.
 *
 * Sélection : case à cocher, Maj pour une plage, Cmd ou Ctrl sur la ligne pour des lignes non contiguës, Échap pour
 * tout désélectionner ; la barre dit combien de conversations sont visées, et distingue lignes visibles et tous les résultats. Menu : clic droit,
 * « … », Maj+F10 ou appui long ; hors de la sélection il ne vise que la ligne pointée, dans la sélection il dit le
 * nombre. Ni le menu ni les gestes rapides n'ouvrent la conversation ni ne la marquent lue.
 */
export type ConversationRowView = {
  mailId: string;
  from: { name: string | null; address: string } | null;
  to: { name: string | null; address: string }[];
  subject: string;
  photo: string | null;
  snippet: string;
  summary: string | null;
  receivedAt: string;
  folder: string;
  messages: number;
  unread: number;
  starred: boolean;
  project: { id: string; label: string; color: string | null } | null;
  type: string | null;
  starredIds: string[];
  unreadIds: string[];
  inboxIds: string[];
  mailIds: string[];
  dueOn: string | null;
  knownSender: boolean;
  canUnsubscribe: boolean;
  snooze: { until: string; back: boolean } | null;
};

const timeFormat = new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });
const dayFormat = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", timeZone: "Europe/Brussels" });
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" });
const untilFormat = new Intl.DateTimeFormat("fr-BE", {
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/Brussels",
});

export function conversationTime(date: Date, today: string): string {
  return dayKey.format(date) === today ? timeFormat.format(date) : dayFormat.format(date);
}

type Action = "read" | "unread" | "star" | "unstar" | "archive" | "trash" | "restore" | "spam" | "unspam";

/** Les mails qu'un geste vise dans une conversation : seulement ceux qu'il change. */
function idsFor(row: ConversationRowView, action: Action): string[] {
  switch (action) {
    case "read":
      return row.unreadIds;
    case "unread":
      return [row.mailId];
    case "star":
      return [row.mailId];
    case "unstar":
      return row.starredIds;
    case "archive":
      return row.inboxIds;
    default:
      return row.mailIds;
  }
}

/**
 * Ce qu'un geste change sur la ligne, tout de suite (audit de vitesse du 25/12/2026) : lu, important, ou la ligne
 * qui quitte la vue. Le serveur confirme derrière ; la liste relue fait foi dès qu'elle arrive.
 */
export type RowPatch =
  { gone: true } | Pick<ConversationRowView, "unread" | "unreadIds"> | Pick<ConversationRowView, "starred" | "starredIds">;

export function instantPatch(row: ConversationRowView, action: Action, archiveLeaves: boolean): RowPatch | null {
  switch (action) {
    case "read":
      return { unread: 0, unreadIds: [] };
    case "unread":
      return { unread: Math.max(1, row.unread), unreadIds: [...new Set([...row.unreadIds, row.mailId])] };
    case "star":
      return { starred: true, starredIds: [...new Set([...row.starredIds, row.mailId])] };
    case "unstar":
      return { starred: false, starredIds: [] };
    case "archive":
      // Hors de la boîte (recherche, « Tout »), une conversation archivée reste affichée : on attend le serveur.
      return archiveLeaves ? { gone: true } : null;
    default:
      return { gone: true };
  }
}

const who = (r: ConversationRowView) =>
  r.folder === "sent"
    ? `À ${r.to.map((a) => a.name || a.address).join(", ") || "—"}`
    : r.from?.name || r.from?.address || "Expéditeur inconnu";

export function ConversationList({
  rows: serverRows,
  today,
  empty,
  selected,
  base,
  summaries,
  trashView,
  spamView,
  snoozeChoices,
  targets,
  results,
  archiveLeaves = false,
}: {
  rows: ConversationRowView[];
  today: string;
  empty: string;
  selected: string | null;
  /** L'adresse de la vue courante sans le fil ouvert ; la ligne y ajoute `fil=`. */
  base: string;
  summaries: boolean;
  /** Dans la Corbeille, « Restaurer » remplace « Corbeille ». */
  trashView: boolean;
  /** Dans les Indésirables, « Ce n'est pas du spam » remplace « Signaler comme spam ». */
  spamView: boolean;
  snoozeChoices: SnoozeChoiceView[];
  targets: ClassifyTargets;
  /** La vue telle que le serveur la relit, et son total : pour agir au-delà des lignes visibles. */
  results: { total: number; max: number; query: Record<string, string | undefined> };
  /** Dans la boîte, archiver fait partir la conversation de la vue. */
  archiveLeaves?: boolean;
}) {
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const anchor = useRef<number | null>(null);
  const [menu, setMenu] = useState<{ index: number; x: number; y: number } | null>(null);
  const [allResults, setAllResults] = useState(false);
  const [tool, setTool] = useState<{ kind: SenderToolKind; mailId: string } | null>(null);
  const [snoozing, setSnoozing] = useState<ConversationRowView[] | null>(null);
  const press = useRef<number | undefined>(undefined);
  // `writing` : on enchaîne les gestes (lu, important, archiver) sans attendre la relecture de la page.
  const { writing: busy, error, run } = useAction();
  // Réponse immédiate : la ligne montre le geste au clic, le serveur confirme derrière.
  const instant = useInstant<RowPatch>(serverRows);
  const patches = instant.values;
  const rows = useMemo(
    () =>
      serverRows.flatMap((r) => {
        const patch = patches[r.mailId];
        if (!patch) return [r];
        return "gone" in patch ? [] : [{ ...r, ...patch }];
      }),
    [serverRows, patches],
  );
  const showNow = (targets: ConversationRowView[], action: Action) => {
    const keys: string[] = [];
    for (const r of targets) {
      const patch = instantPatch(r, action, archiveLeaves);
      if (!patch) continue;
      instant.choose(r.mailId, patch);
      keys.push(r.mailId);
    }
    return () => keys.forEach((key) => instant.undo(key));
  };

  const clear = () => {
    setPicked(new Set());
    setAllResults(false);
  };
  // La sélection « tous les résultats » vaut pour toutes les lignes visibles cochées ; décocher une ligne la quitte.
  const everything = allResults && rows.every((r) => picked.has(r.mailId));
  const n = everything ? results.total : picked.size;

  const hrefFor = (id: string) => `${base}${base.includes("?") ? "&" : "?"}fil=${id}`;
  const chosen = rows.filter((r) => picked.has(r.mailId));

  const apply = (targets: ConversationRowView[], action: Action) => {
    const mailIds = [...new Set(targets.flatMap((r) => idsFor(r, action)))];
    if (!mailIds.length) return;
    const undo = showNow(targets, action);
    void run(() => api("/api/mails/gerer", { body: { mailIds, action } })).then((ok) => (ok ? setPicked(new Set()) : undo()));
  };

  /** Le geste de la barre : sur les lignes choisies, ou sur toute la vue relue par le serveur. */
  const applyBar = (action: Action) => {
    if (!everything) return apply(chosen, action);
    const undo = showNow(rows, action);
    void run(() => api("/api/mails/resultats", { body: { query: results.query, action, expected: results.total } })).then((ok) =>
      ok ? clear() : undo(),
    );
  };

  useEffect(() => {
    const escape = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Escape" && !menu) {
        setPicked(new Set());
        setAllResults(false);
      }
    };
    document.addEventListener("keydown", escape);
    return () => document.removeEventListener("keydown", escape);
  }, [menu]);

  const toggle = (index: number, range: boolean) => {
    // L'ancre se lit maintenant : la mise à jour de l'état peut s'exécuter après qu'elle a changé.
    const start = anchor.current;
    setPicked((prev) => {
      const next = new Set(prev);
      const id = rows[index]!.mailId;
      if (range && start !== null) {
        const [from, to] = [Math.min(start, index), Math.max(start, index)];
        for (let i = from; i <= to; i++) next.add(rows[i]!.mailId);
      } else if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    anchor.current = index;
  };

  const openMenu = (index: number, x: number, y: number) => setMenu({ index, x, y });
  const fromKeys = (index: number) => (event: KeyboardEvent<HTMLElement>) => {
    if ((event.key === "F10" && event.shiftKey) || event.key === "ContextMenu") {
      event.preventDefault();
      const rect = event.currentTarget.getBoundingClientRect();
      openMenu(index, rect.left + 24, rect.top + 24);
    }
  };

  if (!rows.length) return <Empty>{empty}</Empty>;
  const menuTargets = menu ? (picked.has(rows[menu.index]!.mailId) && picked.size > 1 ? chosen : [rows[menu.index]!]) : [];

  return (
    <>
      {picked.size > 0 && (
        <section className="selection-bar" aria-label="Sélection">
          <p className="tiny">
            <strong>
              {n} conversation{n > 1 ? "s" : ""} sélectionnée{n > 1 ? "s" : ""}
            </strong>{" "}
            {everything ? "· tous les résultats, au-delà des lignes visibles" : "parmi les lignes visibles"}
          </p>
          <div className="cluster">
            <button type="button" className="btn small" disabled={busy} onClick={() => applyBar("read")}>
              Marquer lu
            </button>
            <button type="button" className="btn small" disabled={busy} onClick={() => applyBar("unread")}>
              Marquer non lu
            </button>
            <button type="button" className="btn small" disabled={busy} onClick={() => applyBar("star")}>
              Important
            </button>
            <button type="button" className="btn small" disabled={busy} onClick={() => applyBar("archive")}>
              Archiver
            </button>
            {trashView ? (
              <button type="button" className="btn small" disabled={busy} onClick={() => applyBar("restore")}>
                Restaurer
              </button>
            ) : (
              <button type="button" className="btn small" disabled={busy} onClick={() => applyBar("trash")}>
                Corbeille
              </button>
            )}
            <button type="button" className="btn small" disabled={busy} onClick={() => applyBar(spamView ? "unspam" : "spam")}>
              {spamView ? "Pas du spam" : "Spam"}
            </button>
            {!everything && (
              <button type="button" className="btn small" disabled={busy} onClick={() => setSnoozing(chosen)}>
                Mettre en attente…
              </button>
            )}
            {picked.size < rows.length && (
              <button type="button" className="btn small" onClick={() => setPicked(new Set(rows.map((r) => r.mailId)))}>
                Tout sélectionner ({rows.length})
              </button>
            )}
            {picked.size === rows.length && !everything && results.total > rows.length && results.total <= results.max && (
              <button type="button" className="btn small" onClick={() => setAllResults(true)}>
                Tous les résultats ({results.total})
              </button>
            )}
            <button type="button" className="btn small" onClick={clear}>
              Désélectionner
            </button>
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="tiny conv-error">
          {error}
        </p>
      )}
      <ul className="conv-list">
        {rows.map((r, index) => {
          const name = who(r);
          const due = r.dueOn ? formatDue(r.dueOn, null, today) : null;
          const preview = summaries && r.summary ? r.summary : r.snippet;
          const current = selected === r.mailId;
          const isPicked = picked.has(r.mailId);
          const subject = r.subject || "(sans objet)";
          return (
            <li
              key={r.mailId}
              className="conv-row"
              data-unread={r.unread > 0 ? "" : undefined}
              data-picked={isPicked || undefined}
              aria-current={current ? "true" : undefined}
              onContextMenu={(event: MouseEvent<HTMLLIElement>) => {
                // Le menu natif reste dans le corps d'un mail et les champs ; sur la ligne, c'est celui de SYLAS.
                event.preventDefault();
                openMenu(index, event.clientX, event.clientY);
              }}
              onPointerDown={(event: PointerEvent<HTMLLIElement>) => {
                if (event.pointerType !== "touch") return;
                const { clientX, clientY } = event;
                press.current = window.setTimeout(() => openMenu(index, clientX, clientY), 550);
              }}
              onPointerUp={() => window.clearTimeout(press.current)}
              onPointerCancel={() => window.clearTimeout(press.current)}
              onPointerMove={() => window.clearTimeout(press.current)}
            >
              <label className="conv-check">
                <input type="checkbox" checked={isPicked} onChange={() => undefined} onClick={(event) => toggle(index, event.shiftKey)} />
                <span className="sr">Sélectionner : {subject}</span>
              </label>
              <Link
                className="conv-link"
                href={hrefFor(r.mailId)}
                aria-current={current ? "page" : undefined}
                onKeyDown={fromKeys(index)}
                onClick={(event) => {
                  if (event.metaKey || event.ctrlKey || event.shiftKey) {
                    event.preventDefault();
                    toggle(index, event.shiftKey);
                  }
                }}
              >
                <Avatar name={name} photo={r.photo} size={36} />
                <span className="conv-main">
                  <span className="conv-line">
                    <span className="conv-from truncate">
                      {r.unread > 0 && <span className="conv-dot" aria-hidden="true" />}
                      {r.unread > 0 && <span className="sr">Non lu · </span>}
                      {name}
                    </span>
                    <time className="mono tiny muted" dateTime={r.receivedAt}>
                      {conversationTime(new Date(r.receivedAt), today)}
                    </time>
                  </span>
                  <span className="conv-line">
                    <span className="conv-subject truncate">{subject}</span>
                    {r.messages > 1 && (
                      <span className="conv-count" aria-label={`${r.messages} messages`}>
                        {r.messages}
                      </span>
                    )}
                    {r.starred && (
                      <span className="conv-star" aria-label="Important">
                        ★
                      </span>
                    )}
                  </span>
                  {preview && (
                    <span className="conv-preview">
                      {summaries && r.summary && <span className="sr">Résumé par l&apos;IA : </span>}
                      {preview}
                    </span>
                  )}
                </span>
              </Link>
              <div className="conv-extra">
                {r.project && (
                  <Tag kind="project" color={r.project.color}>
                    {r.project.label}
                  </Tag>
                )}
                {r.snooze &&
                  (r.snooze.back ? (
                    <Tag kind="status" tone="info">
                      Revenu de l&apos;attente
                    </Tag>
                  ) : (
                    <Tag kind="status">En attente jusqu&apos;à {untilFormat.format(new Date(r.snooze.until))}</Tag>
                  ))}
                {r.knownSender && <span className="known-sender">Contact</span>}
                {due &&
                  (r.type === "facture" ? (
                    <FicheButton
                      fiche={`echeance:${r.mailId}`}
                      className="due due-open"
                      tone={due.tone}
                      label={`Échéance ${due.label} : ${subject}`}
                    >
                      {due.label}
                    </FicheButton>
                  ) : (
                    <span className="due mono tiny" data-tone={due.tone}>
                      {due.label}
                    </span>
                  ))}
              </div>
              <div className="conv-hover" role="group" aria-label={`Actions : ${subject}`}>
                <QuickButton
                  label={`${r.starred ? "Retirer d'Important" : "Marquer important"} : ${subject}`}
                  title={r.starred ? "Retirer d'Important" : "Marquer important"}
                  icon={r.starred ? "★" : "☆"}
                  pressed={r.starred}
                  disabled={busy}
                  onClick={() => apply([r], r.starred ? "unstar" : "star")}
                />
                <QuickButton
                  label={`${r.unread ? "Marquer lu" : "Marquer non lu"} : ${subject}`}
                  title={r.unread ? "Marquer lu" : "Marquer non lu"}
                  icon={r.unread ? "✓" : "●"}
                  disabled={busy}
                  onClick={() => apply([r], r.unread ? "read" : "unread")}
                />
                {r.inboxIds.length > 0 && (
                  <QuickButton
                    label={`Archiver : ${subject}`}
                    title="Archiver"
                    icon="⤓"
                    disabled={busy}
                    onClick={() => apply([r], "archive")}
                  />
                )}
                {trashView ? (
                  <QuickButton
                    label={`Restaurer : ${subject}`}
                    title="Restaurer"
                    icon="↺"
                    disabled={busy}
                    onClick={() => apply([r], "restore")}
                  />
                ) : (
                  <QuickButton
                    label={`Corbeille : ${subject}`}
                    title="Corbeille"
                    icon="🗑"
                    disabled={busy}
                    onClick={() => apply([r], "trash")}
                  />
                )}
                <FicheButton fiche={`mail:${r.mailId}`} className="btn small icon-btn" label={`Aperçu : ${subject}`}>
                  <span aria-hidden="true">◱</span>
                </FicheButton>
                <button
                  type="button"
                  className="btn small icon-btn"
                  aria-haspopup="menu"
                  aria-label={`Plus d'actions : ${subject}`}
                  title="Plus d'actions"
                  onClick={(event) => {
                    const rect = event.currentTarget.getBoundingClientRect();
                    openMenu(index, rect.left, rect.bottom + 4);
                  }}
                >
                  <span aria-hidden="true">…</span>
                </button>
              </div>
            </li>
          );
        })}
      </ul>
      {menu &&
        // Hors de la colonne : une colonne collante forme son propre empilement, et le lecteur passerait par-dessus.
        createPortal(
          <ConversationMenu
            targets={menuTargets}
            x={menu.x}
            y={menu.y}
            trashView={trashView}
            spamView={spamView}
            onTool={(kind) => setTool({ kind, mailId: menuTargets[0]!.mailId })}
            hrefFor={hrefFor}
            onAction={(action) => apply(menuTargets, action)}
            onSnooze={() => setSnoozing(menuTargets)}
            onClose={() => setMenu(null)}
          />,
          document.body,
        )}
      {tool && (
        <SenderToolDialog
          key={`${tool.kind}/${tool.mailId}`}
          kind={tool.kind}
          mailId={tool.mailId}
          targets={targets}
          onClose={() => setTool(null)}
          onSwitch={(kind) => setTool({ kind, mailId: tool.mailId })}
        />
      )}
      {snoozing && (
        <SnoozeDialog
          open
          onClose={() => setSnoozing(null)}
          mailIds={[...new Set(snoozing.flatMap((r) => r.mailIds))]}
          count={snoozing.length}
          choices={snoozeChoices}
          current={snoozing.length === 1 && snoozing[0]!.snooze && !snoozing[0]!.snooze.back ? snoozing[0]!.snooze.until : null}
        />
      )}
    </>
  );
}

function QuickButton({
  label,
  title,
  icon,
  pressed,
  disabled,
  onClick,
}: {
  label: string;
  title: string;
  icon: string;
  pressed?: boolean;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      className="btn small icon-btn"
      aria-label={label}
      title={title}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      <span aria-hidden="true">{icon}</span>
    </button>
  );
}

function ConversationMenu({
  targets,
  x,
  y,
  trashView,
  spamView,
  hrefFor,
  onTool,
  onAction,
  onSnooze,
  onClose,
}: {
  targets: ConversationRowView[];
  x: number;
  y: number;
  trashView: boolean;
  spamView: boolean;
  hrefFor: (id: string) => string;
  onTool: (kind: SenderToolKind) => void;
  onAction: (action: Action) => void;
  onSnooze: () => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const opener = useRef<Element | null>(typeof document === "undefined" ? null : document.activeElement);
  const close = useCallback(() => {
    onClose();
    if (opener.current instanceof HTMLElement) opener.current.focus();
  }, [onClose]);
  useEffect(() => {
    const element = ref.current;
    element?.querySelector<HTMLElement>("[role=menuitem]")?.focus();
    const away = (event: globalThis.MouseEvent) => {
      if (!element?.contains(event.target as Node)) onClose();
    };
    document.addEventListener("mousedown", away);
    return () => document.removeEventListener("mousedown", away);
  }, [onClose]);
  const one = targets.length === 1 ? targets[0]! : null;
  const unread = targets.some((t) => t.unread > 0);
  const starred = targets.every((t) => t.starred);
  type Item = { label: string; href?: string; newTab?: boolean; act?: () => void } | "—";
  const items: Item[] = [
    ...(one
      ? ([
          { label: "Ouvrir", href: hrefFor(one.mailId) },
          { label: "Ouvrir dans un nouvel onglet", href: `/mails/${one.mailId}`, newTab: true },
          "—",
        ] as Item[])
      : []),
    { label: unread ? "Marquer lu" : "Marquer non lu", act: () => onAction(unread ? "read" : "unread") },
    { label: starred ? "Retirer d'Important" : "Marquer important", act: () => onAction(starred ? "unstar" : "star") },
    "—",
    ...(targets.some((t) => t.inboxIds.length) ? [{ label: "Archiver", act: () => onAction("archive") }] : []),
    trashView ? { label: "Restaurer", act: () => onAction("restore") } : { label: "Mettre à la corbeille", act: () => onAction("trash") },
    { label: "Mettre en attente…", act: onSnooze },
    "—",
    ...(one ? [{ label: "Classer…", act: () => onTool("classer") }] : []),
    ...(one?.canUnsubscribe ? [{ label: "Se désabonner…", act: () => onTool("desabonner") }] : []),
    ...(targets.some((t) => t.folder !== "sent")
      ? [
          spamView
            ? { label: "Ce n'est pas du spam", act: () => onAction("unspam") }
            : { label: "Signaler comme spam", act: () => onAction("spam") },
        ]
      : []),
    ...(one && one.folder !== "sent" ? [{ label: "Bloquer l'expéditeur…", act: () => onTool("bloquer") }] : []),
    ...(one ? (["—", { label: "Créer une tâche, répondre…", href: `/mails/${one.mailId}` }] as Item[]) : []),
  ];
  const actionable = items.filter((i): i is Exclude<Item, "—"> => i !== "—");
  const left = Math.max(8, Math.min(x, (typeof window === "undefined" ? 1024 : window.innerWidth) - 280));
  const top = Math.max(8, Math.min(y, (typeof window === "undefined" ? 768 : window.innerHeight) - actionable.length * 44 - 60));
  const move = (event: KeyboardEvent<HTMLDivElement>) => {
    const entries = [...(ref.current?.querySelectorAll<HTMLElement>("[role=menuitem]") ?? [])];
    const at = entries.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape" || event.key === "Tab") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      entries[(at + (event.key === "ArrowDown" ? 1 : entries.length - 1)) % entries.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      entries[event.key === "Home" ? 0 : entries.length - 1]?.focus();
    }
  };
  const scope = one ? `« ${one.subject || "(sans objet)"} »` : `${targets.length} conversations sélectionnées`;
  return (
    <div
      ref={ref}
      className="context-menu enter-menu"
      role="menu"
      aria-label={`Actions pour ${scope}`}
      style={{ left, top }}
      onKeyDown={move}
    >
      <p className="context-menu-scope tiny muted" aria-hidden="true">
        {scope}
      </p>
      {items.map((item, i) =>
        item === "—" ? (
          <hr key={`sep-${i}`} className="context-menu-sep" />
        ) : item.href ? (
          <a
            key={item.label}
            role="menuitem"
            tabIndex={-1}
            href={item.href}
            target={item.newTab ? "_blank" : undefined}
            rel={item.newTab ? "noopener" : undefined}
            onClick={onClose}
          >
            {item.label}
          </a>
        ) : (
          <button
            key={item.label}
            type="button"
            role="menuitem"
            tabIndex={-1}
            onClick={() => {
              item.act?.();
              onClose();
            }}
          >
            {item.label}
          </button>
        ),
      )}
    </div>
  );
}
