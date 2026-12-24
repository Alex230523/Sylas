"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Orb, type OrbState } from "../hud";
import { submitHandler } from "../forms";
import { api } from "../use-api";
import { ProposalCard, type ProposalView } from "./proposal-card";
import { sendOff } from "../effects";

/**
 * Le chat avec SYLAS (/assistant), avec la voix GRATUITE du navigateur
 * (ADR 0022) : dictée par la reconnaissance vocale de Safari ou Chrome
 * (Web Speech API, français de Belgique) et réponses lues par la synthèse
 * vocale du système. Sur iPhone, « Dis Siri, SYLAS » passe par le Raccourci.
 *
 * L'orbe suit l'échange : écoute, réflexion, parole.
 */
export type ChatMessage = { id: string; role: "user" | "assistant"; text: string; toolsUsed: string[] };

const TOOL_LABELS: Record<string, string> = {
  chercher: "la recherche",
  lister_taches: "tes tâches",
  agenda: "ton agenda",
  mails_a_traiter: "tes mails",
  lire_mail: "un mail",
  meteo: "la météo",
  mega_hub: "le méga hub",
  colis: "tes colis",
  voyages: "tes voyages",
  dernier_texte: "un texte de SYLAS",
};

type Recognition = {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onend: (() => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  start(): void;
  stop(): void;
};

/** Ce que SYLAS a lu pour répondre (les outils de proposition n'y figurent pas). */
function consulted(tools: string[]): string {
  return [...new Set(tools.map((t) => TOOL_LABELS[t]).filter(Boolean))].join(", ");
}

function speechRecognition(): (new () => Recognition) | null {
  const w = window as unknown as { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

// Ce que le navigateur sait faire ne se connaît qu'au client : le rendu
// serveur dit « non », puis React relit la valeur après l'hydratation, sans
// écart d'hydratation ni setState dans un effet.
const neverChanges = () => () => {};
function useBrowserSupports(check: () => boolean): boolean {
  return useSyncExternalStore(neverChanges, check, () => false);
}

// Préférence « lire les réponses à voix haute », gardée dans le navigateur.
// Le stockage peut être refusé (navigation privée) : la valeur en mémoire
// garde alors le choix pendant la visite.
const VOICE_KEY = "sylas.voix";
const VOICE_EVENT = "sylas:voix";
let voiceOverride: boolean | null = null;

function readVoicePreference(): boolean {
  if (voiceOverride !== null) return voiceOverride;
  try {
    return window.localStorage.getItem(VOICE_KEY) === "1";
  } catch {
    return false;
  }
}

function subscribeVoicePreference(onChange: () => void) {
  window.addEventListener("storage", onChange);
  window.addEventListener(VOICE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener(VOICE_EVENT, onChange);
  };
}

function writeVoicePreference(on: boolean) {
  voiceOverride = on;
  try {
    window.localStorage.setItem(VOICE_KEY, on ? "1" : "0");
  } catch {
    // Préférence non gardée d'une visite à l'autre : sans conséquence.
  }
  window.dispatchEvent(new Event(VOICE_EVENT));
}

export function Chat({
  conversationId: initialId,
  messages: initialMessages,
  proposals: initialProposals,
  tainted: initialTainted,
  draft,
}: {
  conversationId: string | null;
  messages: ChatMessage[];
  proposals: ProposalView[];
  tainted: boolean;
  /** Une question préparée ailleurs (« Préparer avec SYLAS »), à relire : jamais envoyée seule. */
  draft?: string;
}) {
  const router = useRouter();
  const [conversationId, setConversationId] = useState(initialId);
  const [messages, setMessages] = useState(initialMessages);
  const [proposals, setProposals] = useState(initialProposals);
  const [tainted, setTainted] = useState(initialTainted);
  const [text, setText] = useState(draft ?? "");
  const [orb, setOrb] = useState<OrbState>("idle");
  const [error, setError] = useState("");
  const voice = useBrowserSupports(() => speechRecognition() !== null);
  const speak = useSyncExternalStore(subscribeVoicePreference, readVoicePreference, () => false);
  const recognition = useRef<Recognition | null>(null);
  const end = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    end.current?.scrollIntoView({ block: "end", behavior: "smooth" });
  }, [messages.length]);

  const say = (reply: string) => {
    if (!speak || !("speechSynthesis" in window)) return;
    const utterance = new SpeechSynthesisUtterance(reply);
    utterance.lang = "fr-BE";
    const voices = window.speechSynthesis.getVoices();
    utterance.voice = voices.find((v) => v.lang === "fr-BE") ?? voices.find((v) => v.lang.startsWith("fr")) ?? null;
    utterance.onstart = () => setOrb("speaking");
    utterance.onend = () => setOrb("idle");
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  };

  const send = async (question: string) => {
    const trimmed = question.trim();
    if (!trimmed || orb === "thinking") return;
    setError("");
    setOrb("thinking");
    setMessages((list) => [...list, { id: `local-${Date.now()}`, role: "user", text: trimmed, toolsUsed: [] }]);
    setText("");
    try {
      let id = conversationId;
      if (!id) {
        id = (await api<{ conversation: { id: string } }>("/api/assistant/conversations", { body: {} })).conversation.id;
        setConversationId(id);
        window.history.replaceState(null, "", `/assistant?c=${id}`);
      }
      const turn = await api<{ reply: string; toolsUsed: string[]; proposals: ProposalView[]; tainted: boolean }>(
        `/api/assistant/conversations/${id}/messages`,
        { body: { text: trimmed } },
      );
      setMessages((list) => [...list, { id: `local-${Date.now()}-r`, role: "assistant", text: turn.reply, toolsUsed: turn.toolsUsed }]);
      setProposals((list) => [...turn.proposals, ...list]);
      setTainted(turn.tainted);
      setOrb("idle");
      say(turn.reply);
      router.refresh();
    } catch (e) {
      setOrb("idle");
      setError((e as Error).message);
      // La question n'a pas été enregistrée : on la rend pour un nouvel essai.
      setMessages((list) => list.slice(0, -1));
      setText(trimmed);
    }
  };

  const listen = () => {
    const Constructor = speechRecognition();
    if (!Constructor) return;
    if (orb === "listening") {
      recognition.current?.stop();
      return;
    }
    const r = new Constructor();
    r.lang = "fr-BE";
    r.interimResults = false;
    r.continuous = false;
    r.onresult = (event) => {
      const heard = Array.from(event.results)
        .map((result) => result[0]?.transcript ?? "")
        .join(" ")
        .trim();
      if (heard) void send(heard);
    };
    r.onerror = (event) => {
      if (event.error !== "no-speech" && event.error !== "aborted")
        setError(event.error === "not-allowed" ? "Micro refusé par le navigateur." : "Dictée interrompue.");
    };
    r.onend = () => setOrb((state) => (state === "listening" ? "idle" : state));
    recognition.current = r;
    setOrb("listening");
    r.start();
  };

  const toggleSpeak = () => {
    const next = !speak;
    if (!next && "speechSynthesis" in window) window.speechSynthesis.cancel();
    writeVoicePreference(next);
  };

  return (
    <div className="chat">
      <div className="chat-head">
        <Orb state={orb} small />
        <p className="tiny soft" aria-live="polite">
          {orb === "listening" && "J'écoute…"}
          {orb === "thinking" && "SYLAS réfléchit et consulte tes données…"}
          {orb === "speaking" && "SYLAS parle."}
          {orb === "idle" &&
            (tainted
              ? "Cette conversation a lu un contenu externe : les propositions y sont bloquées."
              : "Pose une question, ou demande une action : SYLAS la proposera.")}
        </p>
        <button type="button" className="btn small" aria-pressed={speak} onClick={toggleSpeak}>
          {speak ? "Voix : activée" : "Voix : coupée"}
        </button>
      </div>

      <div className="chat-log" role="log" aria-label="Conversation avec SYLAS">
        {messages.length === 0 && (
          <p className="empty">Par exemple : « Qu&apos;est-ce que j&apos;ai demain ? », « Quels mails attendent une réponse ? »</p>
        )}
        {messages.map((m) => (
          <div key={m.id} className="msg" data-role={m.role}>
            <p className="mono tiny muted">{m.role === "user" ? "Toi" : "SYLAS"}</p>
            {m.text && <div className="prose">{m.text}</div>}
            {consulted(m.toolsUsed) && <p className="tiny muted">A consulté : {consulted(m.toolsUsed)}</p>}
          </div>
        ))}
        <div ref={end} />
      </div>

      {/* Les propositions restent visibles une fois décidées : Alex voit ce qu'il a validé ou refusé. */}
      {proposals.length > 0 && (
        <div className="stack" style={{ gap: 8 }} role="group" aria-label="Propositions de cette conversation">
          {proposals.map((p) => (
            <ProposalCard
              key={p.id}
              proposal={p}
              onDecided={(next) => setProposals((list) => list.map((x) => (x.id === next.id ? next : x)))}
            />
          ))}
        </div>
      )}

      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}

      <form
        className="chat-input"
        onSubmit={submitHandler((_data, form) => {
          if (text.trim() && orb !== "thinking") sendOff(form.querySelector('button[type="submit"]'));
          void send(text);
        })}
      >
        <label className="sr" htmlFor="question">
          Ta question à SYLAS
        </label>
        <textarea
          id="question"
          className="input textarea"
          rows={2}
          maxLength={4000}
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              // Même chemin que le bouton : l'envoi part avec son petit effet.
              e.currentTarget.form?.requestSubmit();
            }
          }}
          placeholder="Écris, ou dicte avec le micro…"
        />
        <div className="cluster">
          {voice && (
            <button type="button" className="btn" aria-pressed={orb === "listening"} onClick={listen} disabled={orb === "thinking"}>
              {orb === "listening" ? "Arrêter la dictée" : "Dicter"}
            </button>
          )}
          <button type="submit" className="btn primary" disabled={orb === "thinking" || !text.trim()}>
            Envoyer
          </button>
        </div>
      </form>
    </div>
  );
}

/** « Écouter » un texte (briefing du matin) avec la voix du système. */
/** `label` : le libellé au repos (« Écouter · 2 min » sur Aujourd'hui, plan unique 08). */
export function ListenButton({ text, label = "Écouter", className = "btn small" }: { text: string; label?: string; className?: string }) {
  const [speaking, setSpeaking] = useState(false);
  const supported = useBrowserSupports(() => "speechSynthesis" in window);
  if (!supported) return null;
  return (
    <button
      type="button"
      className={className}
      aria-pressed={speaking}
      onClick={() => {
        if (speaking) {
          window.speechSynthesis.cancel();
          setSpeaking(false);
          return;
        }
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.lang = "fr-BE";
        const voices = window.speechSynthesis.getVoices();
        utterance.voice = voices.find((v) => v.lang === "fr-BE") ?? voices.find((v) => v.lang.startsWith("fr")) ?? null;
        utterance.onend = () => setSpeaking(false);
        window.speechSynthesis.cancel();
        window.speechSynthesis.speak(utterance);
        setSpeaking(true);
      }}
    >
      {speaking ? "Arrêter" : label}
    </button>
  );
}
