"use client";

import { useState } from "react";
import {
  ALERT_FIELD_LABEL,
  ALERT_FIELDS,
  RULE_SCOPE_LABEL,
  RULE_SCOPES,
  type AlertField,
  type Gestures,
  type QuietPeriod,
  type RuleScope,
} from "@/domains/messages/alert-rules";
import { submitHandler } from "../forms";
import { ALERT_CHOICES, type AlertChoice } from "../messages/alert-mode";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

type Option = { id: string; label: string };
const DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

/** Réglages › Messages (Communication V7, étape 09E) : ce qui alerte, ce que l'alerte montre, et les gestes. */
export function AlertSettingsForm({
  defaultMode,
  detailed,
  fields,
  quietInEvents,
}: {
  defaultMode: "notify" | "silent";
  detailed: boolean;
  fields: AlertField[];
  quietInEvents: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const [show, setShow] = useState(detailed);
  return (
    <form
      className="stack"
      aria-label="Réglage général des alertes"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/messages/alertes", {
              body: {
                defaultMode: String(data.get("defaultMode")),
                detailed: data.get("detailed") === "on",
                fields: ALERT_FIELDS.filter((f) => data.get(`champ-${f}`) === "on"),
                quietInEvents: data.get("quietInEvents") === "on",
              },
            }),
          "Alertes enregistrées.",
        );
      })}
    >
      <label className="field">
        <span>Sans règle particulière</span>
        <select className="select" name="defaultMode" defaultValue={defaultMode}>
          <option value="notify">Alerter</option>
          <option value="silent">Rester silencieux</option>
        </select>
      </label>
      <label className="cluster" style={{ minHeight: 44, flexWrap: "nowrap" }}>
        <input type="checkbox" name="quietInEvents" defaultChecked={quietInEvents} /> Tranquille pendant un événement de l&apos;agenda
      </label>
      <label className="cluster" style={{ minHeight: 44, flexWrap: "nowrap" }}>
        <input type="checkbox" name="detailed" checked={show} onChange={(e) => setShow(e.target.checked)} /> Montrer le détail dans
        l&apos;alerte
      </label>
      <p className="tiny muted">
        Sans le détail, l&apos;alerte dit seulement que des messages sont arrivés. Avec, elle peut s&apos;afficher sur l&apos;écran
        verrouillé, selon les réglages de ton téléphone. Une conversation privée n&apos;alerte jamais.
      </p>
      {/* Masqués, pas démontés : les champs choisis ne se perdent pas quand le détail est coupé. */}
      <fieldset hidden={!show}>
        <legend className="tiny">Ce que l&apos;alerte montre</legend>
        <div className="cluster">
          {ALERT_FIELDS.map((f) => (
            <label key={f} className="cluster" style={{ minHeight: 44, flexWrap: "nowrap" }}>
              <input type="checkbox" name={`champ-${f}`} defaultChecked={fields.includes(f)} /> {ALERT_FIELD_LABEL[f]}
            </label>
          ))}
        </div>
        <p className="tiny muted">La photo n&apos;est pas possible : SYLAS ne relève pas les portraits de tes contacts.</p>
      </fieldset>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small primary" disabled={busy}>
          Enregistrer les alertes
        </button>
      </div>
    </form>
  );
}

export type RuleRow = { id: string; scope: RuleScope; target: string; label: string; choice: AlertChoice };

export function AlertRules({ rules, targets }: { rules: RuleRow[]; targets: Record<RuleScope, Option[]> }) {
  const { busy, error, notice, run } = useAction();
  const [scope, setScope] = useState<RuleScope>("conversation");
  const save = (on: { scope: RuleScope; target: string }, mode: AlertChoice, text: string) =>
    run(() => api("/api/messages/alertes/regle", { body: { on, mode } }), text);
  return (
    <div className="stack">
      {rules.length === 0 ? (
        <p className="empty">Aucune règle : le réglage général vaut partout.</p>
      ) : (
        <ul className="list" aria-label="Règles d'alerte" style={{ gap: 6 }}>
          {rules.map((r) => (
            <li key={r.id} className="row" style={{ flexWrap: "wrap" }}>
              <span>
                {r.label}
                <span className="tiny muted">
                  {" "}
                  · {RULE_SCOPE_LABEL[r.scope]} · {ALERT_CHOICES[r.choice]}
                </span>
              </span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => void save({ scope: r.scope, target: r.target }, "default", "Règle retirée.")}
              >
                Retirer<span className="sr"> la règle de {r.label}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="stack"
        aria-label="Ajouter une règle d'alerte"
        onSubmit={submitHandler(async (data) => {
          await save({ scope, target: String(data.get("target")) }, String(data.get("mode")) as AlertChoice, "Règle enregistrée.");
        })}
      >
        <div className="form-grid">
          <label className="field">
            <span>Pour</span>
            <select className="select" value={scope} onChange={(e) => setScope(e.target.value as RuleScope)}>
              {RULE_SCOPES.map((s) => (
                <option key={s} value={s}>
                  {RULE_SCOPE_LABEL[s]}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Laquelle ou lequel</span>
            <select key={scope} className="select" name="target" required defaultValue="">
              <option value="" disabled>
                {targets[scope].length ? "Choisir…" : "Rien à choisir"}
              </option>
              {targets[scope].map((t) => (
                <option key={t.id} value={t.id}>
                  {t.label}
                </option>
              ))}
            </select>
          </label>
          <label className="field">
            <span>Alerte</span>
            <select className="select" name="mode" defaultValue="notify">
              {(["notify", "always", "silent"] as const).map((c) => (
                <option key={c} value={c}>
                  {ALERT_CHOICES[c]}
                </option>
              ))}
            </select>
          </label>
        </div>
        <p className="tiny muted">
          La règle la plus précise gagne : conversation, puis contact (conversation directe seulement), projet, plateforme.
        </p>
        <Feedback error={error} notice={notice} />
        <div>
          <button type="submit" className="btn small" disabled={busy || !targets[scope].length}>
            Ajouter la règle
          </button>
        </div>
      </form>
    </div>
  );
}

export function QuietPeriods({ periods, now }: { periods: QuietPeriod[]; now: string | null }) {
  const { busy, error, notice, run } = useAction();
  const daysText = (days: number[]) => (days.length === 7 ? "tous les jours" : days.map((d) => DAYS[d - 1]).join(", "));
  return (
    <div className="stack">
      <p className="tiny muted">
        {now ? `Tranquille en ce moment : ${now}.` : "Pas de tranquillité en ce moment."} Les messages continuent d&apos;arriver dans SYLAS
        ; rien n&apos;est annoncé après coup. Heures de Bruxelles.
      </p>
      {periods.length > 0 && (
        <ul className="list" aria-label="Périodes de tranquillité" style={{ gap: 6 }}>
          {periods.map((p) => (
            <li key={p.id} className="row" style={{ flexWrap: "wrap" }}>
              <span>
                De {p.startsAt} à {p.endsAt}
                {p.endsAt < p.startsAt ? " le lendemain" : ""}
                <span className="tiny muted"> · {daysText(p.days)}</span>
              </span>
              <button
                type="button"
                className="btn small"
                disabled={busy}
                onClick={() => void run(() => api(`/api/messages/alertes/tranquillite/${p.id}`, { method: "DELETE" }), "Période retirée.")}
              >
                Retirer
                <span className="sr">
                  {" "}
                  la période de {p.startsAt} à {p.endsAt}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="stack"
        aria-label="Ajouter une période de tranquillité"
        onSubmit={submitHandler(async (data) => {
          await run(
            () =>
              api("/api/messages/alertes/tranquillite", {
                body: {
                  days: DAYS.map((_, i) => i + 1).filter((d) => data.get(`jour-${d}`) === "on"),
                  startsAt: String(data.get("startsAt")),
                  endsAt: String(data.get("endsAt")),
                },
              }),
            "Période ajoutée.",
          );
        })}
      >
        <div className="form-grid">
          <label className="field">
            <span>De</span>
            <input className="input" type="time" name="startsAt" required defaultValue="22:00" />
          </label>
          <label className="field">
            <span>À (le lendemain si plus tôt)</span>
            <input className="input" type="time" name="endsAt" required defaultValue="07:30" />
          </label>
        </div>
        <fieldset>
          <legend className="tiny">Jours où elle commence</legend>
          <div className="cluster">
            {DAYS.map((d, i) => (
              <label key={d} className="cluster" style={{ minHeight: 44, flexWrap: "nowrap" }}>
                <input type="checkbox" name={`jour-${i + 1}`} defaultChecked /> {d}
              </label>
            ))}
          </div>
        </fieldset>
        <Feedback error={error} notice={notice} />
        <div>
          <button type="submit" className="btn small" disabled={busy}>
            Ajouter la période
          </button>
        </div>
      </form>
    </div>
  );
}

export function AlertPreview({ threads }: { threads: Option[] }) {
  const [result, setResult] = useState<{ alert: boolean; reason: string; content: { title: string; body: string } | null } | null>(null);
  const [error, setError] = useState("");
  return (
    <div className="stack">
      <label className="field">
        <span>Que se passerait-il maintenant pour…</span>
        <select
          className="select"
          defaultValue=""
          onChange={(e) => {
            setResult(null);
            setError("");
            api<NonNullable<typeof result>>(`/api/messages/alertes/apercu?fil=${e.target.value}`)
              .then(setResult)
              .catch((err: Error) => setError(err.message));
          }}
        >
          <option value="" disabled>
            Choisir une conversation
          </option>
          {threads.map((t) => (
            <option key={t.id} value={t.id}>
              {t.label}
            </option>
          ))}
        </select>
      </label>
      <div role="status">
        {result && (
          <>
            <p>
              <b>{result.alert ? "Alerte" : "Pas d'alerte"}</b> · {result.reason}
            </p>
            {result.content && (
              <p className="panel" style={{ padding: 12 }}>
                <b>{result.content.title}</b>
                <br />
                {result.content.body}
              </p>
            )}
          </>
        )}
      </div>
      {error && <p role="alert">{error}</p>}
    </div>
  );
}

export function GestureSettings({ gestures: g }: { gestures: Gestures }) {
  const { busy, error, notice, run } = useAction();
  const row = (name: string, label: string, value: string) => (
    <label className="field">
      <span>{label}</span>
      <select className="select" name={name} defaultValue={value}>
        <option value="archiver">Archiver</option>
        <option value="lu">Lu / non lu</option>
        <option value="aucun">Rien</option>
      </select>
    </label>
  );
  return (
    <form
      className="stack"
      aria-label="Gestes"
      onSubmit={submitHandler(async (data) => {
        await run(
          () =>
            api("/api/messages/gestes", {
              body: {
                swipeLeft: String(data.get("swipeLeft")),
                swipeRight: String(data.get("swipeRight")),
                doubleTap: String(data.get("doubleTap")),
                bubbleSwipe: data.get("bubbleSwipe") === "on",
                longPress: data.get("longPress") === "on",
                pullRefresh: data.get("pullRefresh") === "on",
              },
            }),
          "Gestes enregistrés.",
        );
      })}
    >
      <div className="form-grid">
        {row("swipeLeft", "Conversation glissée à gauche", g.swipeLeft)}
        {row("swipeRight", "Conversation glissée à droite", g.swipeRight)}
        <label className="field">
          <span>Double appui sur un message</span>
          <select className="select" name="doubleTap" defaultValue={g.doubleTap}>
            <option value="actions">Actions (dont Réagir)</option>
            <option value="repondre">Répondre</option>
            <option value="aucun">Rien</option>
          </select>
        </label>
      </div>
      <div className="cluster">
        <label className="cluster" style={{ minHeight: 44, flexWrap: "nowrap" }}>
          <input type="checkbox" name="bubbleSwipe" defaultChecked={g.bubbleSwipe} /> Glisser un message pour répondre
        </label>
        <label className="cluster" style={{ minHeight: 44, flexWrap: "nowrap" }}>
          <input type="checkbox" name="longPress" defaultChecked={g.longPress} /> Appui long pour les actions
        </label>
        <label className="cluster" style={{ minHeight: 44, flexWrap: "nowrap" }}>
          <input type="checkbox" name="pullRefresh" defaultChecked={g.pullRefresh} /> Tirer pour actualiser
        </label>
      </div>
      <p className="tiny muted">Au doigt seulement. Chaque geste a aussi son bouton.</p>
      <Feedback error={error} notice={notice} />
      <div>
        <button type="submit" className="btn small" disabled={busy}>
          Enregistrer les gestes
        </button>
      </div>
    </form>
  );
}
