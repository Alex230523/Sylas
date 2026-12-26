"use client";

import { useEffect, useRef, useState } from "react";
import type { EntryTranslation, ForeignLanguage } from "@/domains/messages/translations";
import { api } from "../use-api";

/**
 * Les traductions d'une conversation ouverte (V7 MSG9, étape 17D). Elles ne vivent que dans cet écran : le fermer les oublie.
 * « Traduire ce fil » les demande par petits lots, du plus récent au plus ancien ; un message modifié est redemandé.
 */
type Entry = { id: string; text: string; deleted: boolean };
const BATCH = 8;

export type Shown = {
  /** Le texte traduit : s'il change à la source, la traduction ne vaut plus. */
  source: string;
  /** Alex a demandé à revoir l'original. */
  original: boolean;
  /** Demandée par lui sur ce message : « langue inconnue » se dit alors, sinon le message reste tel quel. */
  asked: boolean;
  state: "encours" | "echec" | EntryTranslation["status"];
  error?: string;
  from?: ForeignLanguage;
  text?: string;
  missing?: Extract<EntryTranslation, { status: "traduit" }>["missing"];
};
type Result = { rows: [string, Shown][]; error?: string };

async function load(threadId: string, wanted: readonly Entry[], asked: boolean, from?: ForeignLanguage): Promise<Result> {
  const base = (e: Entry) => ({ source: e.text, original: false, asked });
  try {
    const { messages } = await api<{ messages: EntryTranslation[] }>("/api/messages/traduction", {
      body: { threadId, entryIds: wanted.map((e) => e.id), from },
    });
    const got = new Map(messages.map((m) => [m.id, m]));
    return {
      rows: wanted.map((e) => {
        const t = got.get(e.id);
        // Supprimé entre-temps : la conversation le dira à la prochaine relève.
        if (t?.status !== "traduit") return [e.id, { ...base(e), state: t?.status ?? "inconnue" }];
        return [e.id, { ...base(e), state: t.status, from: t.from, text: t.text, missing: t.missing }];
      }),
    };
  } catch (e) {
    const error = (e as Error).message || "La traduction a échoué.";
    return { rows: asked ? wanted.map((w) => [w.id, { ...base(w), state: "echec", error }]) : [], error };
  }
}

export function useTranslations(threadId: string, entries: readonly Entry[], auto: boolean) {
  const [shown, setShown] = useState<ReadonlyMap<string, Shown>>(new Map());
  const [failed, setFailed] = useState("");
  const [round, setRound] = useState(0);
  const running = useRef(false);

  // Tout le fil : un lot à la fois ; au premier échec, on s'arrête et on le dit, sans insister.
  useEffect(() => {
    if (!auto || failed || running.current) return;
    const wanted = entries.filter((e) => !e.deleted && e.text.trim() && shown.get(e.id)?.source !== e.text).slice(-BATCH);
    if (!wanted.length) return;
    running.current = true;
    void load(threadId, wanted, false).then(({ rows, error }) => {
      running.current = false;
      if (error) setFailed(error);
      setShown((m) => new Map([...m, ...rows]));
      // Le lot suivant.
      setRound((n) => n + 1);
    });
  }, [threadId, auto, failed, entries, shown, round]);

  return {
    /** Une traduction demandée à la main reste ; les autres suivent le choix du fil. */
    of: (id: string) => {
      const t = shown.get(id);
      return t && (auto || t.asked) ? t : undefined;
    },
    shown,
    failed: auto ? failed : "",
    retry: () => setFailed(""),
    translate: (entry: Entry, from?: ForeignLanguage) => {
      setShown((m) => new Map(m).set(entry.id, { source: entry.text, original: false, asked: true, state: "encours" }));
      void load(threadId, [entry], true, from).then(({ rows }) => setShown((m) => new Map([...m, ...rows])));
    },
    toggle: (id: string) =>
      setShown((m) => {
        const current = m.get(id);
        return current ? new Map(m).set(id, { ...current, original: !current.original }) : m;
      }),
  };
}
