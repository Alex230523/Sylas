"use client";

import { useState, type ReactNode } from "react";
import type { ForeignLanguage, ReplyTranslation } from "@/domains/messages/translations";
import { detectLanguage, LANGUAGE_NAMES } from "@/domains/messages/language";
import type { Missing } from "@/domains/messages/translate-text";
import { api } from "../use-api";
import type { Shown } from "./use-translations";
import styles from "./translation.module.css";

/**
 * Traduire dans Messages (V7 MSG9, étape 17D) : un message reçu, lu en français avec son original à un appui ; une réponse,
 * montrée dans ses deux versions avant qu'Alex choisisse. Le moteur est local ; rien n'est envoyé ni enregistré ici.
 */
const FOREIGN = ["nl", "en", "de"] as const satisfies readonly ForeignLanguage[];

const FROM: Record<ForeignLanguage, string> = { nl: "Traduit du néerlandais", en: "Traduit de l'anglais", de: "Traduit de l'allemand" };
const kept = (missing: readonly Missing[]) => missing.map((m) => m.value).join(", ");

/** Le texte d'une bulle : l'original, ou sa traduction avec sa langue. */
export function BubbleText({
  text,
  translation: t,
  links,
  offer,
  onToggle,
  onChoose,
}: {
  text: string;
  translation: Shown | undefined;
  /** Message reçu, traducteur installé : une langue étrangère reconnue se traduit d'un appui, sous la bulle. */
  offer?: boolean;
  /** Rend cliquables les liens de l'original, et eux seuls : le moteur pourrait en abîmer un. */
  links: (text: string, allowed: string) => ReactNode;
  onToggle: () => void;
  onChoose: (from?: ForeignLanguage) => void;
}) {
  const current = t?.source === text ? t : undefined;
  const translated = current?.state === "traduit" && !current.original;
  // Seulement quand la langue est sûre : un message court ou mêlé garde « Traduire » dans ses actions.
  const foreign = offer && !current ? detectLanguage(text) : null;
  return (
    <>
      <span className="msg-text" lang={current?.from && !translated ? current.from : undefined}>
        {links(translated ? current.text! : text, text)}
      </span>
      {current?.state === "traduit" && (
        <>
          {translated && current.missing!.length > 0 && (
            <p className={styles.check}>À vérifier dans l&apos;original : {kept(current.missing!)}</p>
          )}
          <p className={styles.foot}>
            <span>{translated ? FROM[current.from!] : "Original"}</span>
            <button type="button" onClick={onToggle}>
              {translated ? "Voir l'original" : "Voir la traduction"}
            </button>
          </p>
        </>
      )}
      {foreign && foreign !== "fr" && (
        <p className={styles.foot}>
          <button type="button" onClick={() => onChoose()}>
            Traduire<span className="sr"> ce message du {LANGUAGE_NAMES[foreign]}</span>
          </button>
        </p>
      )}
      {current?.asked && current.state !== "traduit" && (
        <div className={styles.foot} role="status">
          {current.state === "encours" && <span>Traduction…</span>}
          {current.state === "francais" && <span>Ce message est déjà en français.</span>}
          {current.state === "trop-long" && <span>Ce message est trop long pour être traduit ici.</span>}
          {current.state === "echec" && (
            <>
              <span>{current.error}</span>
              <button type="button" onClick={() => onChoose()}>
                Réessayer
              </button>
            </>
          )}
          {current.state === "inconnue" && (
            <>
              <span>Langue non reconnue. Traduire de :</span>
              {FOREIGN.map((l) => (
                <button key={l} type="button" onClick={() => onChoose(l)}>
                  {LANGUAGE_NAMES[l]}
                </button>
              ))}
            </>
          )}
        </div>
      )}
    </>
  );
}

/** La réponse d'Alex dans l'autre langue : sa version, la traduite, et ce que la traduite redonne en français. */
export function ReplyTranslator({
  conversationKey,
  text,
  onUse,
  onClose,
}: {
  conversationKey: string;
  text: string;
  onUse: (translated: string) => void;
  onClose: () => void;
}) {
  const [result, setResult] = useState<(ReplyTranslation & { source: string }) | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ask = async (to?: ForeignLanguage) => {
    setBusy(true);
    setError("");
    try {
      setResult({
        ...(await api<ReplyTranslation>("/api/messages/traduction/reponse", { body: { conversationKey, text, to } })),
        source: text,
      });
    } catch (e) {
      setResult(null);
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };
  // Le brouillon a changé depuis : la version montrée n'est plus la sienne.
  const stale = result !== null && result.source !== text;
  return (
    <section className={styles.panel} aria-label="Traduire la réponse">
      <div className="cluster" role="group" aria-label="Langue de la réponse">
        <button type="button" className="btn small" disabled={busy || !text.trim()} onClick={() => void ask()}>
          Leur langue
        </button>
        {FOREIGN.map((l) => (
          <button
            key={l}
            type="button"
            className={`btn small ${styles.choice}`}
            aria-pressed={result?.to === l}
            disabled={busy || !text.trim()}
            onClick={() => void ask(l)}
          >
            En {LANGUAGE_NAMES[l]}
          </button>
        ))}
        <button type="button" className="btn small" onClick={onClose}>
          Fermer la traduction
        </button>
      </div>
      <p className="tiny" role="status">
        {busy ? "Traduction…" : result ? `Traduit en ${LANGUAGE_NAMES[result.to]}. Rien n'est envoyé.` : ""}
      </p>
      {error && (
        <p className="tiny link-error" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          <dl className={styles.versions}>
            <div>
              <dt>Ta version</dt>
              <dd>{result.source}</dd>
            </div>
            <div>
              <dt>En {LANGUAGE_NAMES[result.to]}</dt>
              <dd lang={result.to}>{result.text}</dd>
            </div>
            <div>
              <dt>Ce que ça redonne en français</dt>
              <dd>{result.back}</dd>
            </div>
          </dl>
          {result.missing.length > 0 && <p className={styles.check}>Absent de la version traduite : {kept(result.missing)}</p>}
          <div className="cluster">
            <button type="button" className="btn primary" disabled={busy || stale} onClick={() => onUse(result.text)}>
              Mettre cette version dans la réponse
            </button>
            {stale && <span className="tiny">Ton texte a changé : traduis-le à nouveau.</span>}
          </div>
        </>
      )}
    </section>
  );
}
