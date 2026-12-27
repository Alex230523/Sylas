"use client";

import { useCallback, useEffect, useImperativeHandle, useLayoutEffect, useRef, useState, type Ref } from "react";
import { api, ApiError } from "@/components/use-api";
import { useTextAssistant } from "@/components/writing/text-assistant";
import { FileButtons, FileCard, fileSize, type OutFile } from "./outgoing-file";
import { ReplyTranslator } from "./translation";
import styles from "./inbox.module.css";

/**
 * L'éditeur de réponse de Messages (Communication V7, MSG9), ancré au bas de la conversation.
 *
 * Le brouillon est enregistré pour cette conversation et ce sous-fil seulement : changer de conversation monte un
 * autre éditeur, avec son propre brouillon. Là où l'envoi est autorisé et testé (relève du Mac qui le déclare),
 * « Envoyer » nomme le destinataire et l'application ; ailleurs, « Copier le brouillon » et « Ouvrir dans … »
 * le remplacent, et le brouillon reste jusqu'à ce qu'Alex le supprime. Texte simple, et une photo ou un fichier là où la
 * relève sait les envoyer (18B) ; rien ne part tout seul.
 */
type Capability = { available: boolean; files: boolean; reason: string | null; platform: string | null; group: boolean };
type Send = {
  id: string;
  text: string;
  file: { id: string; name: string; size: number } | null;
  status: "pending" | "claimed" | "sent" | "failed" | "uncertain" | "cancelled";
  error: string | null;
  entryId: string | null;
};
type Draft = { text: string; revision: number; replyTo: { entryId: string; author: string | null; excerpt: string } | null };

export type ComposerHandle = { quote: (message: NonNullable<Draft["replyTo"]>) => void };

const STATUS: Record<Send["status"], string> = {
  pending: "En cours",
  claimed: "En cours",
  sent: "Envoyé",
  failed: "Échec",
  uncertain: "Envoi à vérifier",
  cancelled: "Annulé",
};
/** Pourquoi un envoi n'est pas parti : des codes courts, jamais un texte de la messagerie. */
const REASONS: Record<string, string> = {
  indisponible: "Beeper ou SYLAS ne répondait pas.",
  refuse: "La messagerie a refusé l'envoi.",
  introuvable: "La conversation ou le fichier n'a pas été retrouvé.",
  trop_lourd: "Ce fichier est trop lourd pour cette messagerie.",
  format: "Cette messagerie ne prend pas ce type de fichier.",
  legende: "Cette messagerie ne prend pas ce texte avec un fichier : envoie-les l'un après l'autre.",
  a_confirmer: "Une pièce du même genre est partie de cette conversation après ton envoi. Regarde : est-ce la tienne ?",
};
const EMOJIS = ["😊", "😂", "🙏", "👍", "👏", "🎉", "❤️", "🙂", "😉", "🤔", "👌", "💪", "⚽", "🔥", "✅", "📅"];
const MAX_LINES = 6;

export function MessageComposer({
  conversationKey,
  title,
  app,
  link,
  precise,
  autoFocus = false,
  translator = false,
  handle,
}: {
  conversationKey: string;
  /** Le nom de la personne ou du groupe, tel que l'écran le montre. */
  title: string;
  app: string;
  /** L'adresse de l'application : la conversation précise si un lien autorisé existe, sinon l'application. */
  link: string;
  precise: boolean;
  /** Ouvert depuis « Répondre » du résumé : le curseur va dans le champ, rien n'est transmis. */
  autoFocus?: boolean;
  /** Le traducteur local est installé (17D). */
  translator?: boolean;
  /** « Répondre » sur un message (geste ou menu) : le cite dans le brouillon et place le curseur. */
  handle?: Ref<ComposerHandle>;
}) {
  const [text, setText] = useState("");
  const [replyTo, setReplyTo] = useState<Draft["replyTo"]>(null);
  const [capability, setCapability] = useState<Capability | null>(null);
  const [sends, setSends] = useState<Send[]>([]);
  const [file, setFile] = useState<OutFile | null>(null);
  const [attaching, setAttaching] = useState(false);
  const [status, setStatus] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [emoji, setEmoji] = useState(false);
  const [translating, setTranslating] = useState(false);
  /** Le texte d'avant la version traduite : un bouton y revient. */
  const [before, setBefore] = useState<{ mine: string; used: string } | null>(null);
  const [loaded, setLoaded] = useState(false);
  const field = useRef<HTMLTextAreaElement | null>(null);
  const revision = useRef(0);
  const token = useRef<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const dirty = useRef(false);
  // Les enregistrements se suivent, et l'envoi attend le dernier : arrivé après lui, il ferait revenir en brouillon un
  // texte déjà envoyé (cliquer « Envoyer » quitte le champ, donc enregistre).
  const saving = useRef<Promise<void>>(Promise.resolve());
  // Le texte et la citation les plus récents, pour l'enregistrement fait en quittant la conversation.
  const latest = useRef<{ text: string; replyTo: Draft["replyTo"] }>({ text: "", replyTo: null });
  const key = encodeURIComponent(conversationKey);
  const assistant = useTextAssistant({ value: text, onChange: (v) => change(v), field });

  const load = useCallback(async () => {
    const r = await api<{ draft: Draft | null; file: OutFile | null; capability: Capability; sends: Send[] }>(
      `/api/messages/reponse?conversation=${key}`,
    );
    return r;
  }, [key]);

  useEffect(() => {
    let alive = true;
    void load()
      .then((r) => {
        if (!alive) return;
        setCapability(r.capability);
        setSends(r.sends);
        setFile(r.file);
        if (r.draft) {
          latest.current = { text: r.draft.text, replyTo: r.draft.replyTo };
          setText(r.draft.text);
          setReplyTo(r.draft.replyTo);
          revision.current = r.draft.revision;
        }
        setLoaded(true);
      })
      .catch((e: unknown) => alive && setError(e instanceof ApiError ? e.message : "Brouillon indisponible."));
    return () => {
      alive = false;
    };
  }, [load]);

  // Tant qu'un envoi est en cours, son état est relu régulièrement (l'agent du Mac passe toutes les deux minutes).
  const waiting = sends.some((s) => s.status === "pending" || s.status === "claimed");
  useEffect(() => {
    if (!waiting) return;
    const interval = setInterval(() => {
      void load().then((r) => setSends(r.sends));
    }, 5_000);
    return () => clearInterval(interval);
  }, [waiting, load]);

  // Le champ grandit jusqu'à environ six lignes, puis défile en lui-même.
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = "auto";
    const line = parseFloat(getComputedStyle(el).lineHeight) || 22;
    el.style.height = `${Math.min(el.scrollHeight, line * MAX_LINES + 16)}px`;
  }, [text]);

  useEffect(() => {
    if (autoFocus && loaded) field.current?.focus();
  }, [autoFocus, loaded]);

  const save = (value: string, quote: Draft["replyTo"]) => (saving.current = saving.current.then(() => store(value, quote)));
  const store = async (value: string, quote: Draft["replyTo"]) => {
    try {
      const r = await api<{ revision: number }>("/api/messages/reponse/brouillon", {
        body: { conversationKey, text: value, replyToEntry: quote?.entryId ?? null, revision: revision.current },
      });
      revision.current = r.revision;
      // Un texte tapé pendant l'enregistrement reste à enregistrer.
      if (latest.current.text === value) dirty.current = false;
      setStatus(value.trim() || quote ? "Brouillon enregistré." : "");
    } catch (e) {
      setStatus(
        e instanceof ApiError && e.code === "CONFLICT"
          ? "Brouillon modifié ailleurs : recharge la page."
          : "Brouillon non enregistré : il reste ici.",
      );
    }
  };

  function change(value: string) {
    latest.current = { text: value, replyTo };
    setText(value);
    setError("");
    dirty.current = true;
    token.current = null;
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void save(value, replyTo), 700);
  }

  useImperativeHandle(handle, () => ({
    quote: (message) => {
      if (!loaded) return;
      if (timer.current) clearTimeout(timer.current);
      latest.current = { text, replyTo: message };
      setReplyTo(message);
      void save(text, message);
      field.current?.focus();
      field.current?.scrollIntoView({ block: "nearest" });
    },
  }));

  // En quittant la conversation, un brouillon pas encore enregistré l'est tout de suite (dans SA conversation).
  const saveRef = useRef(save);
  useEffect(() => {
    saveRef.current = save;
  });
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
      if (dirty.current) void saveRef.current(latest.current.text, latest.current.replyTo);
    },
    [],
  );

  const insert = (piece: string) => {
    const el = field.current;
    if (!el) return change(text + piece);
    el.focus();
    const done = typeof document.execCommand === "function" && document.execCommand("insertText", false, piece);
    if (!done) change(text.slice(0, el.selectionStart) + piece + text.slice(el.selectionEnd));
  };

  const send = async () => {
    if ((!text.trim() && !file) || busy || attaching) return;
    if (timer.current) clearTimeout(timer.current);
    // Le même jeton tant que le texte ne change pas : un double clic ou une reprise réseau n'envoie qu'une fois.
    token.current ??= crypto.randomUUID();
    setBusy(true);
    setError("");
    try {
      await saving.current;
      const r = await api<{ send: Send }>("/api/messages/reponse/envoyer", {
        body: { conversationKey, clientToken: token.current, text, fileId: file?.id ?? null },
      });
      setSends((list) => [...list.filter((s) => s.id !== r.send.id), r.send]);
      latest.current = { text: "", replyTo: null };
      dirty.current = false;
      setText("");
      setReplyTo(null);
      setFile(null);
      revision.current = 0;
      token.current = null;
      setStatus("Réponse confiée à la relève du Mac.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Envoi impossible : le brouillon reste ici.");
    } finally {
      setBusy(false);
    }
  };

  const act = async (path: "verifier" | "confirmer" | "reessayer" | "annuler", id: string, answer: { sent?: boolean } = {}) => {
    setError("");
    try {
      await api(`/api/messages/reponse/envois/${path}`, { body: { id, ...answer } });
      const r = await load();
      setSends(r.sends);
      if (path === "annuler") {
        setFile(r.file);
        token.current = null;
        if (r.draft) {
          latest.current = { ...latest.current, text: r.draft.text };
          setText(r.draft.text);
          revision.current = r.draft.revision;
        }
      }
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Action impossible.");
    }
  };

  const empty = !text.trim() && !file;
  const destination = `${capability?.group ? "Groupe " : ""}${title} · ${capability?.platform ?? app}`;
  // Un envoi confirmé par son écho est déjà une bulle du fil : on ne le montre pas deux fois.
  const visible = sends.filter((s) => s.status !== "cancelled" && !(s.status === "sent" && s.entryId));

  return (
    <section className={styles.composer} aria-label={`Répondre : ${destination}`}>
      {visible.length > 0 && (
        <ul className={styles.sends} aria-label="Réponses envoyées depuis SYLAS">
          {visible.map((s) => (
            <li key={s.id} data-status={s.status}>
              <span className={styles.sendText}>
                {s.text}
                {s.file && (
                  <span className="tiny soft" style={{ display: "block" }}>
                    {s.file.name} · {fileSize(s.file.size)}
                  </span>
                )}
                {(s.status === "failed" || s.status === "uncertain") && s.error && REASONS[s.error] && (
                  <span className="tiny" style={{ display: "block" }}>
                    {REASONS[s.error]}
                  </span>
                )}
              </span>
              <span className="cluster">
                <span className="chip">{STATUS[s.status]}</span>
                {s.status === "uncertain" && s.error === "a_confirmer" && (
                  <>
                    <button type="button" className="btn small" onClick={() => void act("confirmer", s.id, { sent: true })}>
                      Oui, c&apos;est parti
                    </button>
                    <button type="button" className="btn small" onClick={() => void act("confirmer", s.id, { sent: false })}>
                      Non, pas parti
                    </button>
                  </>
                )}
                {s.status === "uncertain" && s.error !== "a_confirmer" && (
                  <button type="button" className="btn small" onClick={() => void act("verifier", s.id)}>
                    Vérifier dans l&apos;historique
                  </button>
                )}
                {s.status === "failed" && (
                  <button type="button" className="btn small" onClick={() => void act("reessayer", s.id)}>
                    Réessayer
                  </button>
                )}
                {(s.status === "failed" || s.status === "pending") && (
                  <button type="button" className="btn small" onClick={() => void act("annuler", s.id)}>
                    {s.status === "pending" ? "Annuler l'envoi" : "Remettre dans le brouillon"}
                  </button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      <p className="tiny soft">
        Réponse à <strong>{destination}</strong>
      </p>
      <div className={styles.composerBox}>
        {replyTo && (
          <div className={styles.quote} role="note" aria-label="Message cité">
            <span className="tiny">
              <strong>{replyTo.author ?? "Message"}</strong> : {replyTo.excerpt}
            </span>
            <button
              type="button"
              className="btn small"
              onClick={() => {
                setReplyTo(null);
                void save(text, null);
              }}
            >
              Retirer la citation
            </button>
          </div>
        )}
        {file && (
          <FileCard
            file={file}
            disabled={busy}
            onError={setError}
            onRemoved={() => {
              setFile(null);
              token.current = null;
              setStatus("Fichier retiré.");
              field.current?.focus();
            }}
          />
        )}
        <textarea
          ref={field}
          className={styles.composerField}
          rows={1}
          value={text}
          aria-label={`Message à ${destination}`}
          placeholder={file ? "Ajouter un texte…" : "Écrire une réponse…"}
          disabled={!loaded}
          onChange={(e) => change(e.target.value)}
          onBlur={() => {
            if (dirty.current) {
              if (timer.current) clearTimeout(timer.current);
              void save(text, replyTo);
            }
          }}
        />
        <div className={styles.composerBar}>
          <div className="cluster" role="toolbar" aria-label="Outils de la réponse">
            <button type="button" className="btn small" aria-expanded={emoji} onClick={() => setEmoji((v) => !v)}>
              Emoji
            </button>
            {capability?.available && capability.files && (
              <FileButtons
                conversationKey={conversationKey}
                disabled={busy || attaching}
                onBusy={(value) => {
                  setAttaching(value);
                  if (value) setStatus("Préparation du fichier…");
                }}
                onError={(message) => {
                  setError(message);
                  if (message) setStatus("");
                }}
                onFile={(next) => {
                  setFile(next);
                  token.current = null;
                  setStatus("Fichier joint au brouillon. Il part quand tu envoies.");
                }}
              />
            )}
            <button
              type="button"
              className="btn small"
              onClick={(e) => assistant.open(e.currentTarget.getBoundingClientRect())}
              disabled={!text.trim()}
            >
              Assistant
              {assistant.count ? (
                <>
                  {" "}
                  <span className="writing-count">
                    {assistant.count}
                    <span className="sr"> suggestion{assistant.count > 1 ? "s" : ""}</span>
                  </span>
                </>
              ) : null}
            </button>
            {translator && (
              <button type="button" className="btn small" aria-expanded={translating} onClick={() => setTranslating((v) => !v)}>
                Traduire
              </button>
            )}
            {before && text === before.used && (
              <button
                type="button"
                className="btn small"
                onClick={() => {
                  change(before.mine);
                  setBefore(null);
                }}
              >
                Revenir à mon texte
              </button>
            )}
            {(text || file) && (
              <button
                type="button"
                className="btn small"
                onClick={async () => {
                  if (timer.current) clearTimeout(timer.current);
                  await saving.current;
                  latest.current = { text: "", replyTo: null };
                  dirty.current = false;
                  await api("/api/messages/reponse/brouillon/supprimer", { body: { conversationKey } }).catch(() => undefined);
                  setText("");
                  setReplyTo(null);
                  setFile(null);
                  token.current = null;
                  revision.current = 0;
                  setStatus("Brouillon supprimé.");
                }}
              >
                Supprimer le brouillon
              </button>
            )}
          </div>
          {capability?.available ? (
            <button type="button" className="btn primary" disabled={empty || busy || attaching} onClick={() => void send()}>
              Envoyer<span className="sr"> à {destination}</span>
            </button>
          ) : (
            <div className="cluster">
              <button
                type="button"
                className="btn"
                disabled={!text.trim()}
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(text);
                    setStatus("Brouillon copié.");
                  } catch {
                    setStatus("Copie refusée par le navigateur : sélectionne le texte pour le copier.");
                  }
                }}
              >
                Copier le brouillon
              </button>
              {/* Jamais de texte dans l'adresse : seulement l'application, ou la conversation si un lien autorisé existe. */}
              <a className="btn primary" href={link} target="_blank" rel="noopener noreferrer">
                Ouvrir dans {app}
              </a>
            </div>
          )}
        </div>
        {translating && (
          <ReplyTranslator
            conversationKey={conversationKey}
            text={text}
            onUse={(translated) => {
              setBefore({ mine: text, used: translated });
              change(translated);
              setTranslating(false);
              field.current?.focus();
            }}
            onClose={() => setTranslating(false)}
          />
        )}
        {emoji && (
          <div className={styles.emojis} role="group" aria-label="Emoji">
            {EMOJIS.map((e) => (
              <button key={e} type="button" className="btn small" aria-label={`Insérer ${e}`} onClick={() => insert(e)}>
                {e}
              </button>
            ))}
          </div>
        )}
      </div>
      {capability && !capability.available && (
        <p className="tiny soft">
          {capability.reason} {precise ? "Le lien ouvre cette conversation." : `Dans ${app}, tu devras choisir la conversation.`} Le
          brouillon reste ici jusqu&apos;à ce que tu le supprimes.
        </p>
      )}
      {capability?.available && !capability.files && (
        <p className="tiny soft">Texte seul : les photos et les fichiers demandent la version 2.3 de la relève du Mac.</p>
      )}
      <p className="tiny" role="status">
        {status}
      </p>
      {error && (
        <p className="tiny link-error" role="alert">
          {error}
        </p>
      )}
      {assistant.layer}
    </section>
  );
}
