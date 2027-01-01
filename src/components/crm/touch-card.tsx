"use client";

import Link from "@/components/link";
import { useState } from "react";
import { CADENCES, RESET_ON, cadenceLabel, type Touch, type TouchSuggestion } from "@/domains/crm/touch-rules";
import { formatDay, formatDayYear } from "../format";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./relations.module.css";

/**
 * Relations à entretenir (Communication V7, étape 10C). Une carte propose, Alex décide : rien n'est actif sans
 * « Activer », et aucun bouton ne contacte la personne — « Préparer un message » et « Proposer un rendez-vous »
 * mènent à un brouillon ou à un formulaire.
 */
export type TouchView = Omit<Touch, "lastExchange" | "lastEncounter"> & { lastExchange: string | null; lastEncounter: string | null };
export type SuggestionView = Omit<TouchSuggestion, "lastExchange" | "lastEncounter"> & {
  lastExchange: string | null;
  lastEncounter: string | null;
};

const PATH = "/api/contacts/relations";
const inDays = (n: number) => {
  const d = new Date(Date.now() + n * 86_400_000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Brussels" }).format(d);
};

const STATE: Record<Touch["state"], string> = { due: "À reprendre", waiting: "À jour", snoozed: "Reporté", paused: "Suspendu" };

function LastContacts({ of }: { of: Pick<TouchView, "lastExchange" | "lastEncounter"> }) {
  return (
    <>
      <div>
        <dt>Dernier échange</dt>
        <dd>{of.lastExchange ? formatDayYear(of.lastExchange) : "aucun connu"}</dd>
      </div>
      <div>
        <dt>Dernière rencontre</dt>
        <dd>{of.lastEncounter ? formatDayYear(of.lastEncounter) : "aucune confirmée"}</dd>
      </div>
    </>
  );
}

/**
 * Le rythme d'un rappel : les durées courantes, ou « Autre durée » pour un nombre de jours propre à cette personne
 * (7 à 730). Le champ envoyé s'appelle toujours `days`.
 */
export function CadenceField({ days, label = "Rythme" }: { days: number; label?: string }) {
  const standard = (CADENCES as readonly number[]).includes(days);
  const [choice, setChoice] = useState(standard ? String(days) : "autre");
  const [custom, setCustom] = useState(String(days));
  return (
    <>
      <label className="field">
        <span>{label}</span>
        <select className="select" value={choice} onChange={(e) => setChoice(e.target.value)}>
          {CADENCES.map((d) => (
            <option key={d} value={d}>
              {cadenceLabel(d)}
            </option>
          ))}
          <option value="autre">Autre durée…</option>
        </select>
      </label>
      {choice === "autre" ? (
        <label className="field">
          <span>Nombre de jours</span>
          <input
            className="input"
            name="days"
            type="number"
            inputMode="numeric"
            min={7}
            max={730}
            required
            value={custom}
            onChange={(e) => setCustom(e.target.value)}
          />
        </label>
      ) : (
        <input type="hidden" name="days" value={choice} />
      )}
    </>
  );
}

function RhythmForm({
  personId,
  days,
  resetOn,
  reason,
  submit,
  busy,
  onSubmit,
}: {
  personId: string;
  days: number;
  resetOn: Touch["resetOn"];
  reason: string | null;
  submit: string;
  busy: boolean;
  onSubmit: (body: Record<string, unknown>) => unknown;
}) {
  return (
    <form
      className={styles.form}
      aria-label="Réglage du rappel"
      onSubmit={submitHandler((data) =>
        onSubmit({
          action: "activate",
          personId,
          days: Number(data.get("days")),
          resetOn: String(data.get("resetOn")),
          reason: String(data.get("reason") ?? ""),
        }),
      )}
    >
      <div className="form-grid">
        <CadenceField days={days} />
        <label className="field">
          <span>Ce qui remet le compteur à zéro</span>
          <select className="select" name="resetOn" defaultValue={resetOn}>
            {Object.entries(RESET_ON).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="field">
          <span>Pourquoi (facultatif)</span>
          <input className="input" name="reason" maxLength={200} defaultValue={reason ?? ""} autoComplete="off" />
        </label>
      </div>
      <div>
        <button type="submit" className="btn small primary" disabled={busy}>
          {submit}
        </button>
      </div>
    </form>
  );
}

export function TouchCard({ touch, showName = true }: { touch: TouchView; showName?: boolean }) {
  const { busy, error, notice, run } = useAction();
  const send = (body: Record<string, unknown>, done: string) => run(() => api(PATH, { body }), done);
  const act = (action: string, done: string, extra = {}) => void send({ action, personId: touch.personId, ...extra }, done);
  const active = touch.state !== "paused";
  return (
    <div className={styles.item}>
      <div className={styles.head}>
        {showName ? (
          <Link className={styles.name} href={`/contacts/${touch.personId}?onglet=relation`}>
            {touch.name}
          </Link>
        ) : (
          <span className={styles.name}>Rappel actif, {cadenceLabel(touch.days)}</span>
        )}
        <span className="chip">{STATE[touch.state]}</span>
      </div>
      <dl className={styles.facts}>
        <LastContacts of={touch} />
        <div>
          <dt>Prochaine échéance</dt>
          <dd>{touch.dueOn ? formatDay(touch.dueOn) : "aucune (suspendu)"}</dd>
        </div>
        <div>
          <dt>Rythme</dt>
          <dd>{cadenceLabel(touch.days)}</dd>
        </div>
      </dl>
      <p className={styles.why}>
        Compte à partir de : {RESET_ON[touch.resetOn]}.{touch.reason ? ` Motif : ${touch.reason}` : ""}
      </p>
      {touch.awaitingReply && (
        <p className={styles.why}>
          Tu attends déjà sa réponse à « {touch.awaitingReply.subject} » : <Link href="/mails?vue=suivis">cette relance</Link> suffit, SYLAS
          n&apos;en ajoute pas.
        </p>
      )}
      <div className="cluster">
        <Link
          className={`btn small${touch.state === "due" ? " primary" : ""}`}
          href={`/contacts/${touch.personId}?onglet=relation#message`}
        >
          Préparer un message<span className="sr"> pour {touch.name}</span>
        </Link>
        <Link className="btn small" href={`/contacts/${touch.personId}?onglet=agenda#ajouter-rendez-vous`}>
          Proposer un rendez-vous<span className="sr"> à {touch.name}</span>
        </Link>
        {active ? (
          <>
            <button
              type="button"
              className="btn small"
              disabled={busy}
              onClick={() => act("snooze", "Reporté de deux semaines.", { until: inDays(14) })}
            >
              Dans deux semaines<span className="sr"> : reporter {touch.name}</span>
            </button>
          </>
        ) : (
          <button type="button" className="btn small" disabled={busy} onClick={() => act("resume", "Rappel repris.")}>
            Reprendre<span className="sr"> : {touch.name}</span>
          </button>
        )}
      </div>
      <details>
        <summary className={`tiny ${styles.summary}`}>
          Régler ce rappel<span className="sr"> : {touch.name}</span>
        </summary>
        <RhythmForm
          key={`${touch.days}-${touch.resetOn}-${touch.reason}`}
          personId={touch.personId}
          days={touch.days}
          resetOn={touch.resetOn}
          reason={touch.reason}
          submit="Enregistrer"
          busy={busy}
          onSubmit={(body) => send(body, "Rythme enregistré.")}
        />
        <div className="cluster" style={{ marginTop: 12 }}>
          {active && (
            <button type="button" className="btn small" disabled={busy} onClick={() => act("pause", "Rappel suspendu.")}>
              Suspendre<span className="sr"> : {touch.name}</span>
            </button>
          )}
          <button type="button" className="btn small" disabled={busy} onClick={() => act("disable", "Rappel désactivé.")}>
            Désactiver<span className="sr"> : {touch.name}</span>
          </button>
        </div>
      </details>
      <Feedback error={error} notice={notice} />
    </div>
  );
}

export function SuggestionCard({ suggestion, showName = true }: { suggestion: SuggestionView; showName?: boolean }) {
  const { busy, error, notice, run } = useAction();
  return (
    <div className={styles.item}>
      <div className={styles.head}>
        {showName ? (
          <Link className={styles.name} href={`/contacts/${suggestion.personId}?onglet=relation`}>
            {suggestion.name}
          </Link>
        ) : (
          <span className={styles.name}>Aucun rappel</span>
        )}
        <span className="chip">Proposé, inactif</span>
      </div>
      <dl className={styles.facts}>
        <LastContacts of={suggestion} />
        <div>
          <dt>Rythme proposé</dt>
          <dd>{cadenceLabel(suggestion.days)}</dd>
        </div>
      </dl>
      <p className={styles.why}>{suggestion.reason}</p>
      <details>
        <summary className={`tiny ${styles.summary}`}>
          Activer un rappel<span className="sr"> pour {suggestion.name}</span>
        </summary>
        <RhythmForm
          personId={suggestion.personId}
          days={suggestion.days}
          resetOn="any"
          reason={null}
          submit="Activer"
          busy={busy}
          onSubmit={(body) => run(() => api(PATH, { body }), "Rappel activé.")}
        />
      </details>
      {showName && (
        <div>
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() =>
              void run(() => api(PATH, { body: { action: "dismiss", personId: suggestion.personId } }), "Proposition écartée.")
            }
          >
            Pas pour cette personne<span className="sr"> : {suggestion.name}</span>
          </button>
        </div>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}
