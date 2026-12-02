"use client";

import { useState } from "react";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Commandes d'une règle du centre d'automatisations : interrupteur,
 * « Tester » (essai à blanc, résultat affiché ici), « Lancer maintenant »,
 * horaire d'une règle programmée, suppression d'une règle d'Alex.
 */
type Schedule = { kind: "interval"; minutes: number } | { kind: "daily"; at: string } | { kind: "weekly"; weekday: number; at: string };

type TestResult = { status: "ok" | "skipped" | "error"; summary: string; details: string[] };

const DAYS = ["lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi", "dimanche"];

export function RuleControls({
  id,
  name,
  enabled,
  runnable,
  custom,
}: {
  id: string;
  name: string;
  enabled: boolean;
  runnable: boolean;
  custom: boolean;
}) {
  const { busy, error, notice, run } = useAction();
  const [test, setTest] = useState<TestResult | null>(null);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="cluster">
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={enabled}
            disabled={busy}
            onChange={(e) =>
              void run(
                () => api(`/api/automations/${id}`, { method: "PATCH", body: { enabled: e.target.checked } }),
                e.target.checked ? "Règle allumée." : "Règle coupée.",
              )
            }
          />
          <span>{enabled ? "Allumée" : "Coupée"}</span>
          <span className="sr"> : {name}</span>
        </label>
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() =>
            void run(async () => {
              setTest((await api<{ result: TestResult }>(`/api/automations/${id}/test`, { body: {} })).result);
            })
          }
        >
          Tester<span className="sr"> {name}</span>
        </button>
        {runnable && enabled && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => void run(() => api(`/api/automations/${id}/run`, { body: {} }), "Demandé : le worker la lance dans la minute.")}
          >
            Lancer maintenant<span className="sr"> {name}</span>
          </button>
        )}
        {custom && (
          <button
            type="button"
            className="btn small danger"
            disabled={busy}
            onClick={() => {
              if (window.confirm(`Supprimer la règle « ${name} » et son journal ?`))
                void run(() => api(`/api/automations/${id}`, { method: "DELETE" }));
            }}
          >
            Supprimer<span className="sr"> {name}</span>
          </button>
        )}
      </div>
      {test && (
        <div className="alert" data-tone={test.status === "error" ? "critical" : undefined} role="status">
          <p>
            <strong>Essai à blanc :</strong> {test.summary}.
          </p>
          {test.details.length > 0 && (
            <ul className="tiny">
              {test.details.map((d, i) => (
                <li key={i}>{d}</li>
              ))}
            </ul>
          )}
          <p className="tiny muted">Rien n&apos;a été modifié ni envoyé.</p>
        </div>
      )}
      <Feedback error={error} notice={notice} />
    </div>
  );
}

/** Horaire d'une règle programmée de SYLAS (« Revenir à l'horaire d'origine » possible). */
export function ScheduleEditor({ id, schedule, custom }: { id: string; schedule: Schedule; custom: boolean }) {
  const { busy, error, notice, run } = useAction();
  const [kind, setKind] = useState(schedule.kind);
  return (
    <form
      className="cluster"
      style={{ alignItems: "flex-end" }}
      onSubmit={submitHandler(async (data) => {
        const value: Schedule =
          kind === "interval"
            ? { kind, minutes: Number(data.get("minutes")) }
            : kind === "daily"
              ? { kind, at: String(data.get("at")) }
              : { kind, weekday: Number(data.get("weekday")), at: String(data.get("at")) };
        await run(() => api(`/api/automations/${id}`, { method: "PATCH", body: { schedule: value } }), "Horaire enregistré.");
      })}
    >
      <label className="field">
        <span>Rythme</span>
        <select className="select" value={kind} onChange={(e) => setKind(e.target.value as Schedule["kind"])}>
          <option value="daily">Chaque jour</option>
          <option value="weekly">Chaque semaine</option>
          <option value="interval">Toutes les N minutes</option>
        </select>
      </label>
      {kind === "weekly" && (
        <label className="field">
          <span>Jour</span>
          <select className="select" name="weekday" defaultValue={schedule.kind === "weekly" ? schedule.weekday : 0}>
            {DAYS.map((d, i) => (
              <option key={d} value={i}>
                {d}
              </option>
            ))}
          </select>
        </label>
      )}
      {kind !== "interval" ? (
        <label className="field">
          <span>Heure</span>
          <input className="input" type="time" name="at" required defaultValue={schedule.kind === "interval" ? "08:00" : schedule.at} />
        </label>
      ) : (
        <label className="field">
          <span>Minutes</span>
          <input
            className="input"
            type="number"
            name="minutes"
            min={1}
            max={10080}
            required
            defaultValue={schedule.kind === "interval" ? schedule.minutes : 60}
          />
        </label>
      )}
      <button type="submit" className="btn small" disabled={busy}>
        Enregistrer l&apos;horaire
      </button>
      {custom && (
        <button
          type="button"
          className="btn small"
          disabled={busy}
          onClick={() =>
            void run(() => api(`/api/automations/${id}`, { method: "PATCH", body: { schedule: null } }), "Horaire d'origine rétabli.")
          }
        >
          Horaire d&apos;origine
        </button>
      )}
      <Feedback error={error} notice={notice} />
    </form>
  );
}

const TRIGGERS: Record<string, { label: string; conditions: string[] }> = {
  "mail.triaged": { label: "un mail est trié", conditions: ["mailType", "minUrgency", "contextId"] },
  "task.completed": { label: "une tâche est faite", conditions: ["contextId"] },
  "parcel.updated": { label: "un colis change d'état", conditions: ["parcelStatus"] },
  "hub.request_received": { label: "une demande d'utilisateur arrive", conditions: ["app", "contextId"] },
  "calendar.change_conflicted": { label: "un changement d'agenda est en conflit", conditions: [] },
  "connector.sync_failed": { label: "une synchronisation échoue", conditions: [] },
};

/** Nouvelle règle « quand… alors… » d'Alex : seulement des actions sûres (notification, tâche). */
export function CustomRuleForm({ contexts }: { contexts: { id: string; label: string }[] }) {
  const { busy, error, notice, run } = useAction();
  const [trigger, setTrigger] = useState("mail.triaged");
  const [action, setAction] = useState<"notify" | "create_task">("create_task");
  const conditions = TRIGGERS[trigger]!.conditions;
  return (
    <form
      className="stack"
      onSubmit={submitHandler(async (data, form) => {
        const value = (key: string) => {
          const v = String(data.get(key) ?? "").trim();
          return v === "" ? undefined : v;
        };
        const definition = {
          trigger: { event: trigger },
          conditions: {
            mailType: conditions.includes("mailType") ? value("mailType") : undefined,
            minUrgency: conditions.includes("minUrgency") && value("minUrgency") ? Number(value("minUrgency")) : undefined,
            contextId: conditions.includes("contextId") ? value("contextId") : undefined,
            parcelStatus: conditions.includes("parcelStatus") ? value("parcelStatus") : undefined,
            app: conditions.includes("app") ? value("app") : undefined,
          },
          action:
            action === "notify"
              ? { type: "notify", title: value("title") ?? "", push: data.get("push") === "on" }
              : {
                  type: "create_task",
                  title: value("title") ?? "",
                  contextId: value("taskContext") ?? null,
                  dueInDays: value("dueInDays") === undefined ? null : Number(value("dueInDays")),
                  importance: Number(value("importance") ?? 2),
                },
        };
        const ok = await run(() => api("/api/automations", { body: { name: value("name") ?? "", definition } }), "Règle créée et allumée.");
        if (ok) form.reset();
      })}
    >
      <label className="field">
        <span>Nom de la règle</span>
        <input className="input" name="name" required maxLength={120} placeholder="Factures urgentes → tâche" />
      </label>
      <div className="form-grid">
        <label className="field">
          <span>Quand</span>
          <select className="select" value={trigger} onChange={(e) => setTrigger(e.target.value)}>
            {Object.entries(TRIGGERS).map(([id, t]) => (
              <option key={id} value={id}>
                {t.label}
              </option>
            ))}
          </select>
        </label>
        {conditions.includes("mailType") && (
          <label className="field">
            <span>Type de mail</span>
            <select className="select" name="mailType" defaultValue="">
              <option value="">Tous</option>
              <option value="action">À faire</option>
              <option value="info">Info</option>
              <option value="facture">Facture</option>
              <option value="billet">Billet</option>
              <option value="commande">Commande</option>
              <option value="newsletter">Newsletter</option>
            </select>
          </label>
        )}
        {conditions.includes("minUrgency") && (
          <label className="field">
            <span>Urgence au moins</span>
            <select className="select" name="minUrgency" defaultValue="">
              <option value="">Toutes</option>
              <option value="2">Normale</option>
              <option value="3">Haute</option>
              <option value="4">Critique</option>
            </select>
          </label>
        )}
        {conditions.includes("contextId") && (
          <label className="field">
            <span>Contexte</span>
            <select className="select" name="contextId" defaultValue="">
              <option value="">Tous</option>
              {contexts.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.label}
                </option>
              ))}
            </select>
          </label>
        )}
        {conditions.includes("parcelStatus") && (
          <label className="field">
            <span>Nouvel état</span>
            <select className="select" name="parcelStatus" defaultValue="">
              <option value="">Tous</option>
              <option value="shipped">Expédié</option>
              <option value="delivered">Livré</option>
              <option value="returned">Retourné</option>
            </select>
          </label>
        )}
        {conditions.includes("app") && (
          <label className="field">
            <span>Application</span>
            <select className="select" name="app" defaultValue="">
              <option value="">Toutes</option>
              <option value="powerchair-manager">Powerchair Manager</option>
              <option value="pret">Prêt</option>
              <option value="volte">Volte</option>
            </select>
          </label>
        )}
      </div>
      <div className="form-grid">
        <label className="field">
          <span>Alors</span>
          <select className="select" value={action} onChange={(e) => setAction(e.target.value as "notify" | "create_task")}>
            <option value="create_task">Créer une tâche</option>
            <option value="notify">Me prévenir</option>
          </select>
        </label>
        <label className="field">
          <span>{action === "notify" ? "Texte de la notification" : "Titre de la tâche ({titre} = titre de l'élément)"}</span>
          <input
            className="input"
            name="title"
            required
            maxLength={action === "notify" ? 200 : 300}
            placeholder={action === "notify" ? "Facture urgente reçue" : "Payer : {titre}"}
          />
        </label>
        {action === "create_task" ? (
          <>
            <label className="field">
              <span>Échéance (jours après)</span>
              <input className="input" type="number" name="dueInDays" min={0} max={365} placeholder="aucune" />
            </label>
            <label className="field">
              <span>Importance</span>
              <select className="select" name="importance" defaultValue="2">
                <option value="1">Basse</option>
                <option value="2">Normale</option>
                <option value="3">Haute</option>
                <option value="4">Critique</option>
              </select>
            </label>
            <label className="field">
              <span>Contexte de la tâche</span>
              <select className="select" name="taskContext" defaultValue="">
                <option value="">Celui de l&apos;élément</option>
                {contexts.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.label}
                  </option>
                ))}
              </select>
            </label>
          </>
        ) : (
          <label className="toggle">
            <input type="checkbox" name="push" />
            <span>Aussi sur l&apos;iPhone</span>
          </label>
        )}
      </div>
      <div className="cluster">
        <button type="submit" className="btn primary" disabled={busy}>
          Créer la règle
        </button>
        <Feedback error={error} notice={notice} />
      </div>
    </form>
  );
}
