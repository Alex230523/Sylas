"use client";

import { ThreadDecisions } from "../engagements/decisions";
import { Fragment, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { Dialog } from "../dialog";
import { Avatar } from "../hud";
import { TransformDialog } from "../transform/transform-dialog";
import { useAction, Feedback } from "../use-action";
import { api } from "../use-api";
import type { Gestures } from "@/domains/messages/alert-rules";
import { ThreadAlertChoice, type AlertChoice } from "./alert-mode";
import type { MediaFile } from "@/domains/messages/medias";
import type { VoiceState } from "@/domains/messages/transcripts";
import type { Quoted } from "@/domains/messages/quotes";
import { SubThread } from "./sub-thread";
import { CatchUp } from "./catch-up";
import styles from "./catch-up.module.css";
import { ThreadFilter } from "./thread-filter";
import { ThreadProjects } from "./thread-projects";
import { MediaGallery } from "./media-gallery";
import { autoMediaKeys, MEDIA_MAX_BYTES } from "@/domains/messages/media-format";
import { ToolButton } from "./tool-icons";
import { mediaLabel, MediaPiece, type Media } from "./media-piece";
import { SWIPE_DISTANCE, useGestures } from "./gestures";
import { BubbleText } from "./translation";
import translationStyles from "./translation.module.css";
import { useTranslations } from "./use-translations";

/**
 * Une conversation ouverte (Communication V7, MSG7 et MSG8) : les messages du plus ancien au plus récent, rangés
 * par jour (heure de Bruxelles), « Nouveaux messages » avant le premier entrant non lu, bulles reçues à gauche et
 * envoyées à droite. Si on est en bas, les nouveaux messages suivent ; sinon la position reste et un bouton dit
 * combien sont arrivés. Les pages anciennes se chargent sans saut ; la recherche garde la position d'origine.
 *
 * Lecture : seulement quand la conversation a été ouverte volontairement, que l'onglet est visible et que le
 * dernier message affiché l'est vraiment, un court instant ; le curseur ne recule jamais. Ni la relève, ni le
 * survol, ni la liste ne marquent rien. Aucun accusé n'est envoyé à qui que ce soit.
 */
type Entry = {
  id: string;
  direction: "in" | "out";
  author: string | null;
  text: string;
  media: Media[];
  /** Les pièces déjà demandées à la relève du Mac, et où elles en sont. */
  files: MediaFile[];
  /** Le texte des vocaux, ou pourquoi il manque. */
  voices: VoiceState[];
  kind: string;
  sentAt: string;
  editedAt: string | null;
  deleted: boolean;
  truncated: boolean;
  textLength: number;
  replyTo: string | null;
  quoted: Quoted | null;
  saved: boolean;
  replies: number;
  sortKey: string;
};
type Page = { entries: Entry[]; hasMore: boolean };

const day = new Intl.DateTimeFormat("fr-BE", {
  weekday: "long",
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/Brussels",
});
const dayKey = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" });
const time = new Intl.DateTimeFormat("fr-BE", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/Brussels" });
const SEEN_DELAY_MS = 700;
/** À partir de dix non-lus, SYLAS propose de les résumer (V7, choix 31). */
const MANY_UNREAD = 10;

/**
 * Les liens d'un message deviennent cliquables (http et https seulement) ; le reste est du texte. Dans une traduction, seuls
 * les liens de l'original le sont.
 */
function withLinks(text: string, original = text): ReactNode[] {
  const allowed: string[] = original.match(/https?:\/\/[^\s<>"]+/g) ?? [];
  return text.split(/(https?:\/\/[^\s<>"]+)/g).map((part, i) =>
    allowed.includes(part) ? (
      <a key={i} href={part} target="_blank" rel="noopener noreferrer nofollow">
        {part}
      </a>
    ) : (
      <Fragment key={i}>{part}</Fragment>
    ),
  );
}

export function ThreadConversation({
  threadId,
  title,
  group,
  authorPhotos,
  platform,
  readSortKey,
  lastMessageAt,
  unread,
  voluntary,
  favorite,
  pinned,
  categories,
  categoryOptions,
  mainProject,
  otherProjects,
  projects,
  archived,
  muted,
  translate,
  privateMode,
  alert,
  gestures,
  appLink,
  onQuote,
  onArchived,
}: {
  threadId: string;
  title: string;
  group: boolean;
  /** Groupe : les photos connues des auteurs récents, par nom (celles de la mosaïque) ; les autres gardent leurs initiales. */
  authorPhotos?: Readonly<Record<string, string>>;
  platform: string;
  /** Le curseur de lecture à l'ouverture : « Nouveaux messages » se place juste après. */
  readSortKey: string | null;
  /** Change quand la relève apporte du nouveau : la conversation se recharge. */
  lastMessageAt: number;
  unread: number;
  /** Ouverte par Alex (et non présélectionnée par la liste) : seule une ouverture volontaire marque lu. */
  voluntary: boolean;
  favorite: boolean;
  pinned: boolean;
  categories: string[];
  categoryOptions: { section: string; categories: { id: string; label: string }[] }[];
  mainProject: { id: string; label: string } | null;
  otherProjects: string[];
  projects: { id: string; label: string }[];
  archived: boolean;
  muted: boolean;
  /** Le traducteur local (17D) : pas installé, installé, ou « Traduire ce fil ». */
  translate: "absent" | "sur-demande" | "fil";
  privateMode: boolean;
  alert: AlertChoice;
  gestures: Gestures;
  appLink: string;
  onQuote: (message: { entryId: string; author: string | null; excerpt: string }) => void;
  onArchived: () => void;
}) {
  const [menu, setMenu] = useState<Entry | null>(null);
  const [transforming, setTransforming] = useState<string | null>(null);
  const [entries, setEntries] = useState<Entry[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState("");
  const [arrived, setArrived] = useState(0);
  const [marker] = useState(readSortKey);
  const [query, setQuery] = useState("");
  const [hit, setHit] = useState(0);
  const [infos, setInfos] = useState(false);
  const [more, setMore] = useState(false);
  // Une fenêtre ouverte depuis « Plus d'actions » : celle-ci se ferme d'abord et rend le focus à son bouton, qui
  // devient ainsi le point de retour de la fenêtre suivante (Échap ramène sur « Plus d'actions », pas dans le vide).
  const moreButton = useRef<HTMLButtonElement>(null);
  const afterMore = (open: () => void) => {
    setMore(false);
    window.setTimeout(() => {
      moreButton.current?.focus();
      open();
    }, 0);
  };
  const [searching, setSearching] = useState(false);
  const [gallery, setGallery] = useState(false);
  const [filtering, setFiltering] = useState(false);
  const [catching, setCatching] = useState(false);
  /** Les non-lus à l'ouverture : lire la conversation les fait tomber à zéro, la proposition reste. */
  const [waiting] = useState(unread);
  /** Le fil de réponses ouvert (Slack) : sa racine ou l'une de ses réponses. */
  const [openThread, setOpenThread] = useState<string | null>(null);
  /** La réponse d'où l'on est parti voir le message cité : un bouton y ramène. */
  const [cameFrom, setCameFrom] = useState<string | null>(null);
  const scroller = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const origin = useRef<number | null>(null);
  const keepFrom = useRef<number | null>(null);
  const sentUpTo = useRef<string | null>(null);
  const { busy, error, notice, run } = useAction();
  const router = useRouter();
  const translations = useTranslations(threadId, entries, translate === "fil");
  // Les dernières photos et vidéos se demandent d'elles-mêmes ; Slack ne donne pas ses fichiers.
  const autoMedia = useMemo(
    () => (platform === "Slack" ? new Set<string>() : autoMediaKeys(entries, MEDIA_MAX_BYTES)),
    [entries, platform],
  );

  const fetchPage = useCallback(
    (before?: Entry) =>
      api<Page>(
        `/api/messages/fils/${threadId}/messages${before ? `?avant=${encodeURIComponent(`${before.sortKey}:${before.id}`)}` : ""}`,
        {
          method: "GET",
        },
      ),
    [threadId],
  );
  const failWith = (e: unknown) => {
    setFailed((e as Error).message || "La conversation n'a pas pu être chargée.");
    setLoading(false);
  };

  // La page la plus récente, à l'ouverture et à chaque relève : les nouveaux messages s'ajoutent, les anciens se
  // mettent à jour (modification, suppression) ; si on n'était pas en bas, un bouton dit combien sont arrivés.
  useEffect(() => {
    let live = true;
    fetchPage()
      .then((page) => {
        if (!live) return;
        setFailed("");
        setLoading(false);
        setEntries((current) => {
          const fresh = page.entries.filter((e) => !current.some((c) => c.id === e.id));
          if (current.length && !atBottom.current) setArrived((n) => n + fresh.filter((e) => e.direction === "in").length);
          if (!current.length) setHasMore(page.hasMore);
          const updated = current.map((c) => page.entries.find((e) => e.id === c.id) ?? c);
          return [...updated, ...fresh];
        });
      })
      .catch((e) => live && failWith(e));
    return () => {
      live = false;
    };
  }, [fetchPage, lastMessageAt]);

  const loadOlder = (first: Entry) =>
    fetchPage(first)
      .then((page) => {
        keepFrom.current = scroller.current ? scroller.current.scrollHeight - scroller.current.scrollTop : null;
        setEntries((current) => [...page.entries.filter((e) => !current.some((c) => c.id === e.id)), ...current]);
        setHasMore(page.hasMore);
      })
      .catch(failWith);

  // Placement : en bas à la première page et quand on suivait déjà ; à la même place après une page ancienne.
  useLayoutEffect(() => {
    const node = scroller.current;
    if (!node) return;
    if (keepFrom.current !== null) {
      node.scrollTop = node.scrollHeight - keepFrom.current;
      keepFrom.current = null;
    } else if (atBottom.current) node.scrollTop = node.scrollHeight;
  }, [entries, translations.shown]);

  // Un lien vers un message précis (`#bulle-…`, étape 10B) : on remonte jusqu'à lui, cinquante pages au plus, puis on le montre.
  const wanted = useRef("");
  const hashRead = useRef(false);
  const pagesUp = useRef(0);
  // Un lien vers un message ou une citation peut viser loin : 2 000 messages au plus.
  const maxPagesUp = useRef(50);
  const [seeking, setSeeking] = useState<"" | "oui" | "trop-loin">("");
  useEffect(() => {
    if (!entries.length) return;
    if (!hashRead.current) {
      // Lue une fois les messages là : au premier rendu, une navigation interne n'a pas encore mis l'adresse à jour. Et
      // seulement pour la conversation que le lien ouvre, pas pour celle qu'Alex choisit ensuite dans la liste.
      hashRead.current = true;
      const { hash, search } = window.location;
      if (new URLSearchParams(search).get("fil")?.toLowerCase() === threadId)
        wanted.current = /^#bulle-([0-9a-f-]{36})$/.exec(hash)?.[1] ?? "";
    }
    if (!wanted.current) return;
    const node = document.getElementById(`bulle-${wanted.current}`);
    if (node) {
      wanted.current = "";
      atBottom.current = false;
      node.dataset.target = "true";
      node.scrollIntoView({ block: "center" });

      setSeeking("");
    } else if (hasMore && pagesUp.current < maxPagesUp.current) {
      pagesUp.current += 1;
      void loadOlder(entries[0]!);
    } else {
      wanted.current = "";
      setSeeking("trop-loin");
    }
    // `loadOlder` change à chaque rendu ; seule l'arrivée de messages relance la recherche.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [entries, hasMore, threadId]);

  /** Depuis la galerie : le message, en remontant plus loin que pour un simple lien (2 000 messages au plus). */
  const reveal = (id: string, from: string | null = null) => {
    setGallery(false);
    setFiltering(false);
    setCatching(false);
    setOpenThread(null);
    setCameFrom(from);
    document.querySelectorAll('[data-target="true"]').forEach((n) => n.removeAttribute("data-target"));
    wanted.current = id;
    pagesUp.current = 0;
    setSeeking("oui");
    // Une nouvelle liste, même identique, relance la recherche du message.
    setEntries((current) => [...current]);
  };

  const markRead = useCallback(
    (upTo: string) => {
      if (sentUpTo.current === upTo) return;
      sentUpTo.current = upTo;
      void api("/api/messages/fils/lecture", { body: { threadId, upToEntryId: upTo, read: true, origin: "vue" } })
        // Les compteurs de la liste et du menu suivent ; la conversation ouverte ne bouge pas.
        .then(() => router.refresh())
        .catch(() => {
          sentUpTo.current = null;
        });
    },
    [threadId, router],
  );

  // Le dernier message affiché, visible au moins à moitié, onglet visible, un court instant : c'est une lecture.
  const last = entries.at(-1);
  useEffect(() => {
    const node = last ? document.getElementById(`bulle-${last.id}`) : null;
    // Derrière « Rattraper », un message qui arrive n'a pas été vu.
    if (!voluntary || catching || !node || !last || typeof IntersectionObserver === "undefined") return;
    let visible = false;
    let timer: number | undefined;
    const arm = () => {
      window.clearTimeout(timer);
      if (visible && document.visibilityState === "visible") timer = window.setTimeout(() => markRead(last.id), SEEN_DELAY_MS);
    };
    const observer = new IntersectionObserver(
      ([entry]) => {
        visible = Boolean(entry && entry.intersectionRatio >= 0.5);
        arm();
      },
      { root: scroller.current, threshold: [0, 0.5, 1] },
    );
    observer.observe(node);
    document.addEventListener("visibilitychange", arm);
    return () => {
      window.clearTimeout(timer);
      observer.disconnect();
      document.removeEventListener("visibilitychange", arm);
    };
  }, [voluntary, catching, last, markRead]);

  const matches = useMemo(() => {
    const words = query.trim().toLocaleLowerCase("fr");
    return words ? entries.filter((e) => !e.deleted && e.text.toLocaleLowerCase("fr").includes(words)).map((e) => e.id) : [];
  }, [entries, query]);
  const goTo = (index: number) => {
    if (!matches.length) return;
    if (origin.current === null) origin.current = scroller.current?.scrollTop ?? 0;
    const next = (index + matches.length) % matches.length;
    setHit(next);
    document.getElementById(`bulle-${matches[next]}`)?.scrollIntoView({ block: "center" });
  };
  const clearSearch = () => {
    setQuery("");
    if (scroller.current && origin.current !== null) scroller.current.scrollTop = origin.current;
    origin.current = null;
  };

  const quote = (e: Entry) =>
    onQuote({
      entryId: e.id,
      author: e.direction === "out" ? "Vous" : e.author,
      excerpt: e.text.replace(/\s+/g, " ").slice(0, 140) || "Pièce jointe",
    });
  const save = (e: Entry) =>
    run(
      async () => {
        await api("/api/messages/enregistres", { body: { entryId: e.id, saved: !e.saved } });
        setEntries((current) => current.map((c) => (c.id === e.id ? { ...c, saved: !e.saved } : c)));
      },
      e.saved ? "Retiré des messages enregistrés." : "Enregistré : à retrouver dans Messages enregistrés.",
      { refresh: false },
    );
  const firstNew =
    marker === null ? entries.find((e) => e.direction === "in")?.id : entries.find((e) => e.direction === "in" && e.sortKey > marker)?.id;
  const authors = [...new Set(entries.filter((e) => e.direction === "in" && e.author).map((e) => e.author!))];
  const files = entries.flatMap((e) => e.media.map((m, i) => ({ key: `${e.id}-${i}`, entry: e, media: m })));
  const links = entries.flatMap((e) =>
    (e.text.match(/https?:\/\/[^\s<>"]+/g) ?? []).map((url, i) => ({ key: `${e.id}-${i}`, url, entry: e })),
  );

  return (
    <div className="thread-conv">
      <div className="thread-conv-tools">
        {/* Les gestes de tous les jours en icônes ; le reste derrière « ⋯ » (maquette « Messages simplifiés »). */}
        <span className="cluster thread-conv-icons" role="toolbar" aria-label="Actions de la conversation">
          <ToolButton
            icon="star"
            label="Favori"
            pressed={favorite}
            disabled={busy}
            onClick={() => void run(() => api("/api/messages/fils/classement", { body: { threadId, flag: "favorite", value: !favorite } }))}
          />
          <ToolButton
            icon="search"
            label="Chercher dans la conversation"
            pressed={searching}
            onClick={() => {
              if (searching) clearSearch();
              setSearching(!searching);
            }}
          />
          <ToolButton
            icon="pin"
            label="Épingler"
            pressed={pinned}
            disabled={busy}
            onClick={() => void run(() => api("/api/messages/fils/classement", { body: { threadId, flag: "pinned", value: !pinned } }))}
          />
          <ToolButton
            icon="check"
            label="Marquer tout le fil lu"
            disabled={busy || unread === 0}
            onClick={() => void run(() => api("/api/messages/fils/lecture", { body: { threadId, read: true, origin: "geste" } }))}
          />
          <ToolButton
            icon="mute"
            label="Sourdine"
            pressed={muted}
            disabled={busy}
            onClick={() =>
              void run(
                () => api("/api/messages/fils/classement", { body: { threadId, flag: "muted", value: !muted } }),
                muted
                  ? "Sourdine retirée."
                  : "En sourdine : plus dans les résumés, Aujourd'hui, les alertes ni les compteurs. À retrouver sous « En sourdine ».",
              )
            }
          />
          <ToolButton icon="more" label="Plus d'actions" popup buttonRef={moreButton} onClick={() => setMore(true)} />
        </span>
        {searching && (
          <>
            <label className="field thread-conv-search">
              <span className="sr">Chercher dans la conversation</span>
              <input
                className="input"
                type="search"
                autoFocus
                placeholder="Chercher dans la conversation"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setHit(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") goTo(e.shiftKey ? hit - 1 : hit + 1);
                  if (e.key === "Escape") clearSearch();
                }}
              />
            </label>
            {query && (
              <span className="cluster" role="status">
                <span className="tiny">
                  {matches.length ? `${hit + 1} sur ${matches.length}` : "Aucun résultat dans les messages chargés"}
                </span>
                <button type="button" className="btn small" disabled={!matches.length} onClick={() => goTo(hit - 1)}>
                  Précédent
                </button>
                <button type="button" className="btn small" disabled={!matches.length} onClick={() => goTo(hit + 1)}>
                  Suivant
                </button>
                <button type="button" className="btn small" onClick={clearSearch}>
                  Fermer la recherche
                </button>
              </span>
            )}
          </>
        )}
      </div>
      {more && (
        <Dialog open onClose={() => setMore(false)} title="Plus d'actions">
          <div className="cluster">
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                setMore(false);
                void run(
                  () => api("/api/messages/fils/lecture", { body: { threadId, read: false, origin: "geste" } }),
                  "Non lu dans SYLAS seulement : la source ne sait pas le reproduire.",
                );
              }}
            >
              Marquer non lu
            </button>
            <button
              type="button"
              className="btn"
              disabled={busy}
              onClick={() => {
                setMore(false);
                void run(() => api("/api/messages/fils/classement", { body: { threadId, flag: "archived", value: !archived } })).then(
                  (ok) => ok && onArchived(),
                );
              }}
            >
              {archived ? "Sortir des archives" : "Archiver"}
            </button>
            {translate !== "absent" && (
              <button
                type="button"
                className={`btn ${translationStyles.choice}`}
                aria-pressed={translate === "fil"}
                disabled={busy}
                onClick={() => {
                  setMore(false);
                  void run(() =>
                    api("/api/messages/fils/classement", { body: { threadId, flag: "translate", value: translate !== "fil" } }),
                  );
                }}
              >
                Traduire ce fil
              </button>
            )}
            <button type="button" className="btn" onClick={() => afterMore(() => setCatching(true))}>
              Rattraper
            </button>
            {group && (
              <button type="button" className="btn" onClick={() => afterMore(() => setFiltering(true))}>
                Filtrer
              </button>
            )}
            <button type="button" className="btn" onClick={() => afterMore(() => setGallery(true))}>
              Galerie
            </button>
            <button type="button" className="btn" onClick={() => afterMore(() => setInfos(true))}>
              Infos
            </button>
          </div>
        </Dialog>
      )}
      <Feedback error={error} notice={notice} />
      {translations.failed && (
        <p className="tiny" role="alert">
          {translations.failed}{" "}
          <button type="button" className="btn small" onClick={translations.retry}>
            Réessayer
          </button>
        </p>
      )}
      {seeking && (
        <p className="tiny" role="status">
          {seeking === "oui" ? "Recherche du message…" : "Ce message est trop ancien pour être montré ici : remonte la conversation."}
        </p>
      )}
      {cameFrom && !seeking && (
        <div>
          <button type="button" className="btn small" onClick={() => reveal(cameFrom)}>
            Revenir à la réponse
          </button>
        </div>
      )}
      <div
        ref={scroller}
        className="thread-conv-scroll"
        tabIndex={0}
        role="log"
        aria-label={`Messages de ${title}`}
        onScroll={(e) => {
          const node = e.currentTarget;
          atBottom.current = node.scrollHeight - node.scrollTop - node.clientHeight < 48;
          if (atBottom.current && arrived) setArrived(0);
        }}
      >
        {hasMore && (
          <button type="button" className="btn small thread-conv-older" onClick={() => entries[0] && void loadOlder(entries[0])}>
            Messages plus anciens
          </button>
        )}
        {loading && <p className="tiny muted">Chargement…</p>}
        {failed && <p role="alert">{failed}</p>}
        {!loading && !failed && entries.length === 0 && <p className="tiny muted">Aucun message relevé dans cette conversation.</p>}
        {entries.map((e, i) => {
          const previous = entries[i - 1];
          const next = entries[i + 1];
          const newDay = !previous || dayKey.format(new Date(previous.sentAt)) !== dayKey.format(new Date(e.sentAt));
          const sameAsPrevious = previous && !newDay && previous.direction === e.direction && previous.author === e.author;
          const endsSequence =
            !next ||
            next.direction !== e.direction ||
            next.author !== e.author ||
            dayKey.format(new Date(next.sentAt)) !== dayKey.format(new Date(e.sentAt));
          const matched = matches[hit] === e.id;
          return (
            <Fragment key={e.id}>
              {newDay && (
                <p className="thread-day" role="separator">
                  {day.format(new Date(e.sentAt))}
                </p>
              )}
              {e.id === firstNew && (
                <p className="thread-new-marker" role="note">
                  Nouveaux messages
                </p>
              )}
              {e.id === firstNew && waiting >= MANY_UNREAD && !privateMode && (
                <div className={styles.marker}>
                  <button type="button" className="btn small" onClick={() => setCatching(true)} aria-haspopup="dialog">
                    Résumer les {waiting} messages non lus
                  </button>
                </div>
              )}
              <div
                id={`bulle-${e.id}`}
                className="msg-row"
                data-dir={e.direction}
                data-follow={sameAsPrevious || undefined}
                data-match={matched || undefined}
              >
                {group && e.direction === "in" && !sameAsPrevious && e.author && (
                  <p className="msg-author">
                    <Avatar name={e.author} photo={authorPhotos?.[e.author]} size={24} />
                    {e.author}
                  </p>
                )}
                <Bubble
                  gestures={gestures}
                  disabled={e.deleted}
                  onReply={() => quote(e)}
                  onActions={() => setMenu(e)}
                  label={`Actions du message de ${e.direction === "out" ? "vous" : (e.author ?? title)}, ${time.format(new Date(e.sentAt))}`}
                >
                  {e.deleted ? (
                    <span className="muted">Message supprimé</span>
                  ) : (
                    <>
                      {e.replyTo && <QuotedMessage quoted={e.quoted} title={title} onShow={(id) => reveal(id, e.id)} />}
                      {e.text && (
                        <BubbleText
                          text={e.text}
                          translation={translations.of(e.id)}
                          links={withLinks}
                          offer={translate !== "absent" && e.direction === "in"}
                          onToggle={() => translations.toggle(e.id)}
                          onChoose={(from) => translations.translate(e, from)}
                        />
                      )}
                      {e.media.map((m, j) => (
                        <MediaPiece
                          key={j}
                          entryId={e.id}
                          index={j}
                          media={m}
                          file={e.files.find((f) => f.index === j) ?? null}
                          voice={e.voices.find((v) => v.index === j) ?? null}
                          platform={platform}
                          about={`de ${e.direction === "out" ? "vous" : (e.author ?? title)}, ${time.format(new Date(e.sentAt))}`}
                          available={platform !== "Slack"}
                          auto={autoMedia.has(`${e.id}:${j}`)}
                        />
                      ))}
                      {e.truncated && (
                        <p className="tiny">Texte coupé par la relève : {e.textLength.toLocaleString("fr-BE")} caractères à la source.</p>
                      )}
                    </>
                  )}
                </Bubble>
                {e.replies > 0 && (
                  <button type="button" className="btn small msg-replies" aria-haspopup="dialog" onClick={() => setOpenThread(e.id)}>
                    {e.replies} réponse{e.replies > 1 ? "s" : ""}
                    <span className="sr"> au message de {e.direction === "out" ? "vous" : (e.author ?? title)}</span>
                  </button>
                )}
                <time className={endsSequence ? "msg-time" : "msg-time sr"} dateTime={e.sentAt}>
                  {e.direction === "out" ? "Vous · " : ""}
                  {time.format(new Date(e.sentAt))}
                  {e.editedAt ? " · modifié" : ""}
                  {e.saved ? " · enregistré" : ""}
                </time>
              </div>
            </Fragment>
          );
        })}
      </div>
      {arrived > 0 && (
        <button
          type="button"
          className="btn small thread-conv-arrived"
          onClick={() => {
            if (scroller.current) scroller.current.scrollTop = scroller.current.scrollHeight;
            setArrived(0);
          }}
        >
          ↓ {arrived} nouveau{arrived > 1 ? "x" : ""} message{arrived > 1 ? "s" : ""}
        </button>
      )}
      {menu && (
        <BubbleMenu
          entry={menu}
          platform={platform}
          appLink={appLink}
          onReply={() => {
            const chosen = menu;
            setMenu(null);
            // La fenêtre se ferme d'abord : sinon elle reprendrait le focus au champ de réponse.
            window.setTimeout(() => quote(chosen), 0);
          }}
          onSave={() => {
            const chosen = menu;
            setMenu(null);
            void save(chosen);
          }}
          onTranslate={
            translate === "absent" || !menu.text.trim()
              ? undefined
              : () => {
                  const chosen = menu;
                  setMenu(null);
                  translations.translate(chosen);
                }
          }
          onTransform={() => {
            setTransforming(menu.id);
            setMenu(null);
          }}
          onClose={() => setMenu(null)}
        />
      )}
      {transforming && <TransformDialog source={{ type: "message", id: transforming }} onClose={() => setTransforming(null)} />}
      {openThread && (
        <SubThread
          key={openThread}
          threadId={threadId}
          entryId={openThread}
          title={title}
          onReveal={(id) => reveal(id)}
          onClose={() => setOpenThread(null)}
        />
      )}
      {catching && (
        <CatchUp
          threadId={threadId}
          title={title}
          marker={marker}
          latest={entries.at(-1)?.id ?? null}
          onReveal={(id) => reveal(id)}
          onClose={() => setCatching(false)}
        />
      )}
      {filtering && (
        <ThreadFilter
          threadId={threadId}
          title={title}
          knownAuthors={authors}
          onReveal={(id) => reveal(id)}
          onClose={() => setFiltering(false)}
        />
      )}
      {gallery && (
        <MediaGallery
          threadId={threadId}
          title={title}
          platform={platform}
          available={platform !== "Slack"}
          knownAuthors={authors}
          onReveal={(id) => reveal(id)}
          onClose={() => setGallery(false)}
        />
      )}
      {infos && (
        <ThreadInfos
          title={title}
          platform={platform}
          group={group}
          authors={authors}
          authorPhotos={authorPhotos}
          files={files.map((f) => ({
            key: f.key,
            label: `${mediaLabel(f.media)}${f.media.name ? ` · ${f.media.name}` : ""}`,
            at: f.entry.sentAt,
          }))}
          links={links.map((l) => ({ key: l.key, url: l.url, at: l.entry.sentAt }))}
          threadId={threadId}
          categories={categories}
          categoryOptions={categoryOptions}
          projectChoice={<ThreadProjects threadId={threadId} main={mainProject} others={otherProjects} projects={projects} />}
          alert={alert}
          privateMode={privateMode}
          onReveal={(id) => {
            setInfos(false);
            reveal(id);
          }}
          onClose={() => setInfos(false)}
        />
      )}
    </div>
  );
}

/** Le message cité, reconnaissable et cliquable ; s'il n'a pas été relevé ou s'il est supprimé, c'est dit. */
function QuotedMessage({ quoted, title, onShow }: { quoted: Quoted | null; title: string; onShow: (id: string) => void }) {
  if (!quoted) return <p className="msg-quote">En réponse à un message que SYLAS n&apos;a pas relevé</p>;
  const who = quoted.outgoing ? "Vous" : (quoted.author ?? title);
  if (quoted.deleted) return <p className="msg-quote">En réponse à un message supprimé</p>;
  return (
    <button type="button" className="msg-quoted" onClick={() => onShow(quoted.id)}>
      <span className="sr">Voir le message cité. </span>
      <strong>{who}</strong>
      <span>{quoted.excerpt}</span>
    </button>
  );
}

/** Une bulle : glisser pour répondre, appui long ou double appui pour les actions, et toujours un bouton. */
function Bubble({
  gestures,
  disabled,
  onReply,
  onActions,
  label,
  children,
}: {
  gestures: Gestures;
  disabled: boolean;
  onReply: () => void;
  onActions: () => void;
  label: string;
  children: ReactNode;
}) {
  const { offset, handlers } = useGestures(
    disabled
      ? {}
      : {
          onSwipeRight: gestures.bubbleSwipe ? onReply : undefined,
          onLongPress: gestures.longPress ? onActions : undefined,
          onDoubleTap: gestures.doubleTap === "actions" ? onActions : gestures.doubleTap === "repondre" ? onReply : undefined,
        },
  );
  return (
    <div className="msg-line">
      <div
        className="msg-bubble"
        tabIndex={-1}
        data-armed={offset >= SWIPE_DISTANCE || undefined}
        style={offset ? { transform: `translateX(${offset}px)` } : undefined}
        {...handlers}
      >
        {children}
      </div>
      {!disabled && (
        <button type="button" className="msg-actions" aria-label={label} aria-haspopup="dialog" onClick={onActions}>
          ⋯
        </button>
      )}
    </div>
  );
}

function BubbleMenu({
  entry,
  platform,
  appLink,
  onReply,
  onSave,
  onTranslate,
  onTransform,
  onClose,
}: {
  entry: Entry;
  platform: string;
  appLink: string;
  onReply: () => void;
  onSave: () => void;
  /** Absent quand il n'y a pas de traducteur local, ou pas de texte. */
  onTranslate?: () => void;
  onTransform: () => void;
  onClose: () => void;
}) {
  const [status, setStatus] = useState("");
  return (
    <Dialog open onClose={onClose} title="Actions du message" subtitle={entry.author ?? undefined}>
      <div className="stack">
        {entry.text && <p className="msg-selectable">{entry.text}</p>}
        <div className="cluster">
          <button type="button" className="btn" onClick={onReply}>
            Répondre
          </button>
          <button type="button" className="btn" onClick={onSave}>
            {entry.saved ? "Retirer des enregistrés" : "Enregistrer"}
          </button>
          {onTranslate && (
            <button type="button" className="btn" onClick={onTranslate}>
              Traduire
            </button>
          )}
          <button type="button" className="btn" onClick={onTransform}>
            Transformer en…
          </button>
          {entry.text && (
            <button
              type="button"
              className="btn"
              onClick={() =>
                navigator.clipboard.writeText(entry.text).then(
                  () => setStatus("Texte copié."),
                  () => setStatus("Copie refusée : sélectionne le texte ci-dessus."),
                )
              }
            >
              Copier le texte
            </button>
          )}
          <a className="btn" href={appLink} target="_blank" rel="noopener noreferrer">
            Réagir dans {platform}
          </a>
        </div>
        <p className="tiny muted">La relève ne sait pas envoyer de réaction : {platform} s&apos;ouvre pour le faire.</p>
        <p className="tiny" role="status">
          {status}
        </p>
      </div>
    </Dialog>
  );
}

const TABS = ["participants", "decisions", "projets", "classement", "alertes", "fichiers", "liens"] as const;
const TAB_LABELS: Record<(typeof TABS)[number], string> = {
  participants: "Participants",
  decisions: "Décisions",
  projets: "Projets",
  classement: "Catégories",
  alertes: "Alertes",
  fichiers: "Fichiers",
  liens: "Liens",
};

/**
 * « Infos » (MSG7) : une fenêtre centrée de 560 px, seulement sur ce bouton ; onglets sans changer de fil. Échap, la
 * croix ou un clic à côté la ferment et rendent le focus au bouton (élément <dialog> natif).
 */
function ThreadInfos({
  title,
  platform,
  group,
  authors,
  authorPhotos,
  files,
  links,
  threadId,
  categories,
  categoryOptions,
  projectChoice,
  alert,
  privateMode,
  onReveal,
  onClose,
}: {
  title: string;
  platform: string;
  group: boolean;
  authors: string[];
  authorPhotos?: Readonly<Record<string, string>>;
  files: { key: string; label: string; at: string }[];
  links: { key: string; url: string; at: string }[];
  threadId: string;
  categories: string[];
  categoryOptions: { section: string; categories: { id: string; label: string }[] }[];
  projectChoice: ReactNode;
  alert: AlertChoice;
  privateMode: boolean;
  onReveal: (entryId: string) => void;
  onClose: () => void;
}) {
  const [tab, setTab] = useState<(typeof TABS)[number]>("participants");
  const [chosen, setChosen] = useState(() => new Set(categories));
  const { busy, error, notice, run } = useAction();
  const date = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", timeZone: "Europe/Brussels" });
  return (
    <Dialog open onClose={onClose} title={title} subtitle={`${platform}${group ? " · groupe" : ""}`}>
      <div className="thread-infos">
        <div role="tablist" aria-label="Infos de la conversation" className="tabs">
          {TABS.map((t) => (
            <button
              key={t}
              type="button"
              role="tab"
              id={`infos-${t}`}
              aria-selected={tab === t}
              aria-controls={`infos-panneau-${t}`}
              onClick={() => setTab(t)}
            >
              {TAB_LABELS[t]}
            </button>
          ))}
        </div>
        <div role="tabpanel" id={`infos-panneau-${tab}`} aria-labelledby={`infos-${tab}`} className="thread-infos-panel">
          {tab === "participants" &&
            (authors.length ? (
              <ul className="list">
                {authors.map((a) => (
                  <li key={a} className="cluster">
                    <Avatar name={a} photo={authorPhotos?.[a]} size={32} /> {a}
                  </li>
                ))}
                <li className="muted">Vous</li>
              </ul>
            ) : (
              <p className="muted">
                Seuls les auteurs des messages relevés sont connus ; la liste complète des membres n&apos;est pas transmise.
              </p>
            ))}
          {tab === "decisions" && <ThreadDecisions threadId={threadId} onShow={onReveal} />}
          {tab === "projets" && projectChoice}
          {tab === "classement" && (
            <form
              className="stack"
              onSubmit={(event) => {
                event.preventDefault();
                void run(
                  () => api("/api/messages/fils/categories", { body: { threadId, categoryIds: [...chosen] } }),
                  "Catégories enregistrées.",
                );
              }}
            >
              <p className="tiny muted">Pour toute la conversation, jamais pour un message seul. Les mêmes catégories que les Mails.</p>
              {categoryOptions.map((section) => (
                <fieldset key={section.section} className="category-section">
                  <legend className="tiny">{section.section}</legend>
                  <div className="cluster">
                    {section.categories.map((c) => (
                      <label key={c.id} className="category-choice">
                        <input
                          type="checkbox"
                          checked={chosen.has(c.id)}
                          onChange={(e) =>
                            setChosen((prev) => {
                              const next = new Set(prev);
                              if (e.target.checked) next.add(c.id);
                              else next.delete(c.id);
                              return next;
                            })
                          }
                        />
                        {c.label}
                      </label>
                    ))}
                  </div>
                </fieldset>
              ))}
              <div>
                <button type="submit" className="btn small primary" disabled={busy}>
                  Enregistrer les catégories
                </button>
              </div>
              <Feedback error={error} notice={notice} />
            </form>
          )}
          {tab === "alertes" && <ThreadAlertChoice threadId={threadId} value={alert} privateMode={privateMode} />}
          {tab === "fichiers" &&
            (files.length ? (
              <ul className="list">
                {files.map((f) => (
                  <li key={f.key} className="row">
                    <span>{f.label}</span>
                    <span className="tiny muted">{date.format(new Date(f.at))}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Aucune pièce jointe dans les messages chargés.</p>
            ))}
          {tab === "liens" &&
            (links.length ? (
              <ul className="list">
                {links.map((l) => (
                  <li key={l.key} className="row">
                    <a href={l.url} target="_blank" rel="noopener noreferrer nofollow" className="truncate">
                      {l.url}
                    </a>
                    <span className="tiny muted">{date.format(new Date(l.at))}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="muted">Aucun lien dans les messages chargés.</p>
            ))}
        </div>
      </div>
    </Dialog>
  );
}
