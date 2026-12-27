"use client";

import Link from "@/components/link";
import { useRef, useState, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import { formatCents } from "@/domains/finances/format";
import { label, PLANT_STATUSES, PRIORITIES, SPACE_STATUSES } from "@/domains/homestead/format";
import { cadenceLabel, rangeLabel } from "@/domains/homestead/plan-calc";
import type { FurnitureFronts } from "@/domains/inventory/library";
import {
  amountLabel,
  FLOW_DIRECTIONS,
  FURNITURE_STYLES,
  MATERIALS,
  NETWORKS,
  PANES,
  PART_KINDS,
  levelName,
  type Network,
  type Pane,
} from "@/domains/homestead/plan-format";
import type { PlanPart } from "@/domains/homestead/plan";
import type { PlanView } from "@/domains/homestead/plan-view";
import { zonedParts } from "@/lib/time";
import { submitHandler } from "../../forms";
import { api } from "../../use-api";

/**
 * Fenêtres flottantes du plan 3D (lot 10) : un clic sur une partie les ouvre
 * toutes, de part et d'autre de la vue. Chacune se déplace à la souris, au
 * doigt ou au clavier (flèches sur la poignée), se ferme, et sa place est
 * retenue pour la prochaine fois. Sur téléphone, elles s'empilent sous la vue.
 */
export type PaneState = { x: number; y: number; hidden: boolean };
type Run = (work: () => Promise<unknown>, success?: string) => Promise<boolean>;

export function FloatingPane({
  pane,
  title,
  state,
  onMove,
  onClose,
  maxHeight,
  children,
}: {
  pane: Pane;
  title: string;
  state: PaneState;
  onMove: (x: number, y: number, done: boolean) => void;
  onClose: () => void;
  maxHeight?: number;
  children: ReactNode;
}) {
  const drag = useRef<{ dx: number; dy: number } | null>(null);
  // On tire la fenêtre par son en-tête (sauf le bouton Fermer) ; la poignée sert au clavier.
  const start = (event: ReactPointerEvent<HTMLElement>) => {
    if ((event.target as HTMLElement).closest(".plan-pane-close")) return;
    // Sur téléphone, les fenêtres sont empilées sous la vue : rien à déplacer.
    if (window.matchMedia("(max-width: 700px)").matches) return;
    drag.current = { dx: event.clientX - state.x, dy: event.clientY - state.y };
    event.currentTarget.setPointerCapture(event.pointerId);
  };
  const move = (event: ReactPointerEvent<HTMLElement>) => {
    if (drag.current) onMove(Math.round(event.clientX - drag.current.dx), Math.round(event.clientY - drag.current.dy), false);
  };
  const end = (event: ReactPointerEvent<HTMLElement>) => {
    if (!drag.current) return;
    drag.current = null;
    onMove(Math.round(state.x), Math.round(state.y), true);
    event.currentTarget.releasePointerCapture(event.pointerId);
  };
  const keys = (event: KeyboardEvent<HTMLButtonElement>) => {
    const step = event.shiftKey ? 64 : 16;
    const delta = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[event.key];
    if (!delta) return;
    event.preventDefault();
    onMove(state.x + delta[0]!, state.y + delta[1]!, true);
  };
  return (
    <section className="plan-pane" aria-label={title} data-pane={pane} style={{ left: state.x, top: state.y, maxHeight }}>
      <header className="plan-pane-head" onPointerDown={start} onPointerMove={move} onPointerUp={end}>
        <button type="button" className="plan-pane-grip" aria-label={`Déplacer la fenêtre ${title} (flèches du clavier)`} onKeyDown={keys}>
          <span aria-hidden="true">⠿</span>
        </button>
        <h2>{title}</h2>
        <button type="button" className="plan-pane-close" aria-label={`Fermer la fenêtre ${title}`} onClick={onClose}>
          <span aria-hidden="true">×</span>
        </button>
      </header>
      <div className="plan-pane-body">{children}</div>
    </section>
  );
}

// ── Contenu des fenêtres ──────────────────────────────────────────────

type Fronts = FurnitureFronts;
type PaneProps = { part: PlanPart; view: PlanView; fronts?: Fronts; run: Run; busy: boolean; onSelect: (id: string) => void };

const num = (data: FormData, key: string) => {
  const v = String(data.get(key) ?? "").replace(",", ".");
  return v === "" ? null : Number(v);
};
const str = (data: FormData, key: string) => {
  const v = String(data.get(key) ?? "").trim();
  return v === "" ? null : v;
};

/** La partie et ses pièces (les flux et l'entretien d'un bâtiment se lisent pièce par pièce). */
function family(part: PlanPart, view: PlanView): PlanPart[] {
  return [part, ...view.parts.filter((p) => p.parentId === part.id)];
}

export function PaneContent({ pane, ...props }: PaneProps & { pane: Pane }) {
  switch (pane) {
    case "overview":
      return <Overview {...props} />;
    case "energy":
      return <Flows {...props} networks={["power", "heat", "waste"]} />;
    case "water":
      return <Flows {...props} networks={["water"]} />;
    case "care":
      return <Care {...props} />;
    case "actions":
      return <Actions {...props} />;
    case "todo":
      return <Todo {...props} />;
    case "budget":
      return <Budget {...props} />;
    case "plants":
      return <Plants {...props} />;
    case "finds":
      return <Finds {...props} />;
    case "storage":
      return <Storage {...props} />;
  }
}

/** Lot 12 : ce qu'un meuble range (ou les meubles d'une pièce), et le lien vers sa vue de près. */
function Storage({ part, view, fronts = {}, onSelect }: PaneProps) {
  const furniture = part.kind === "furniture" ? [part] : view.parts.filter((p) => p.parentId === part.id && p.kind === "furniture");
  if (!furniture.length)
    return <p className="tiny muted">Aucun meuble ici. En mode « Modifier le plan », choisis la pièce puis « Ajouter un meuble ».</p>;
  return (
    <ul className="list" style={{ gap: 8 }}>
      {furniture.map((f) => {
        const shelves = fronts[f.id] ?? [];
        const books = shelves.reduce((n, s) => n + s.spines.filter((x) => !x.object).length, 0);
        const objects = shelves.reduce((n, s) => n + s.spines.filter((x) => x.object).length, 0);
        const style = FURNITURE_STYLES[f.furnitureStyle ?? "bookcase"];
        const usedMm = shelves.reduce((n, s) => n + s.spines.reduce((m, b) => m + b.mm, 0), 0);
        const columns = shelves.length ? Math.max(...shelves.map((s) => s.col)) + 1 : 1;
        const capacityMm = shelves.length * ((f.w * 1000) / columns - 20);
        const ratio = capacityMm > 0 ? Math.min(1, usedMm / capacityMm) : 0;
        return (
          <li key={f.id} className="stack" style={{ gap: 4 }}>
            <div className="row">
              {part.kind === "furniture" ? (
                <b>{f.name}</b>
              ) : (
                <button type="button" className="lnk" onClick={() => onSelect(f.id)}>
                  {f.name}
                </button>
              )}
              <span className="tiny muted">
                {style.surface ? style.label : `${shelves.length} étagère${shelves.length > 1 ? "s" : ""}`} · {books} livre
                {books > 1 ? "s" : ""}
                {objects ? `, ${objects} objet${objects > 1 ? "s" : ""}` : ""}
              </span>
            </div>
            {f.objectId && (
              <span className="tiny inline-links">
                C&apos;est <Link href={`/inventaire/objets/${f.objectId}`}>{f.objectName ?? "un objet de l'inventaire"}</Link>
              </span>
            )}
            <div className="bar" role="img" aria-label={`${f.name} : rempli à ${Math.round(ratio * 100)} %`}>
              <span style={{ ["--value" as string]: `${Math.round(ratio * 100)}%` }} />
            </div>
            <Link className="tiny" href={`/inventaire/bibliotheque/meuble/${f.id}`}>
              Ouvrir {f.name}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}

function Overview({ part, view, onSelect }: PaneProps) {
  const parent = part.parentId ? view.parts.find((p) => p.id === part.parentId) : null;
  const rooms = view.parts.filter((p) => p.parentId === part.id);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <dl className="facts">
        <dt>Sorte</dt>
        <dd>{PART_KINDS[part.kind].label}</dd>
        <dt>Emprise</dt>
        <dd className="mono">
          {part.w} × {part.d} m · {Math.round(part.w * part.d)} m²
        </dd>
        {part.kind === "building" ? (
          <>
            <dt>Niveaux</dt>
            <dd>
              {[...part.levels]
                .sort((a, b) => b.level - a.level)
                .map((l) => l.name)
                .join(", ")}
            </dd>
          </>
        ) : (
          <>
            <dt>Hauteur</dt>
            <dd className="mono">{part.h} m</dd>
          </>
        )}
        {parent && (
          <>
            <dt>Dans</dt>
            <dd>
              <button type="button" className="lnk" onClick={() => onSelect(parent.id)}>
                {parent.name}
              </button>{" "}
              · {levelName(part.level)}
            </dd>
          </>
        )}
        <dt>Matière</dt>
        <dd>{MATERIALS[part.material]}</dd>
        <dt>Zone Home Assistant</dt>
        <dd>{part.haArea ?? "aucune"}</dd>
        {part.space && (
          <>
            <dt>État</dt>
            <dd>
              {label(SPACE_STATUSES, part.space.status)} · phase {part.space.phase} · priorité{" "}
              {label(PRIORITIES, part.space.priority).toLowerCase()}
            </dd>
          </>
        )}
      </dl>
      {rooms.length > 0 && (
        <div>
          <p className="tiny muted">Pièces</p>
          <ul className="list" style={{ gap: 4 }}>
            {rooms.map((r) => (
              <li key={r.id}>
                <button type="button" className="lnk" onClick={() => onSelect(r.id)}>
                  {r.name}
                </button>{" "}
                <span className="tiny muted">· {levelName(r.level)}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {part.notes && <p className="tiny">{part.notes}</p>}
      {part.spaceId && (
        <Link className="lnk" href={`/homestead/espaces/${part.spaceId}`}>
          Ouvrir la fiche de l&apos;espace
        </Link>
      )}
    </div>
  );
}

function Flows({ part, view, run, busy, networks }: PaneProps & { networks: Network[] }) {
  const ids = new Set(family(part, view).map((p) => p.id));
  const names = new Map(view.parts.map((p) => [p.id, p.name]));
  const flows = view.flows.filter((f) => ids.has(f.partId) && networks.includes(f.network));
  const [direction, setDirection] = useState<"consume" | "produce" | "store">("consume");
  const [network, setNetwork] = useState<Network>(networks.includes("power") ? "power" : networks[0]!);
  const [name, setName] = useState("");
  const [sensor, setSensor] = useState("");
  // Les capteurs dont l'unité va avec le réseau choisi d'abord ; les autres restent choisissables (un kWh de chaleur, par exemple).
  const suggested = view.meters.filter((m) => m.network === network);
  const others = view.meters.filter((m) => m.network !== network);
  const pickSensor = (id: string) => {
    setSensor(id);
    const meter = view.meters.find((m) => m.entityId === id);
    if (!meter) return;
    if (!name.trim()) setName(meter.name);
    if (meter.network && networks.includes(meter.network)) setNetwork(meter.network);
  };
  return (
    <div className="stack" style={{ gap: 8 }}>
      {networks.map((network) => {
        const mine = flows.filter((f) => f.network === network);
        if (!mine.length && networks.length > 1) return null;
        return (
          <div key={network}>
            <p className="tiny muted">{NETWORKS[network].label} · par jour, estimé</p>
            {mine.length === 0 ? (
              <p className="tiny muted">Rien d&apos;estimé pour l&apos;instant.</p>
            ) : (
              <ul className="list" style={{ gap: 4 }}>
                {mine.map((f) => {
                  const real = view.flowReal[f.id];
                  return (
                    <li key={f.id} className="row">
                      <span>
                        {f.name}
                        {f.partId !== part.id && <span className="tiny muted"> · {names.get(f.partId)}</span>}
                        <span className="tiny muted"> · {FLOW_DIRECTIONS[f.direction].toLowerCase()}</span>
                      </span>
                      <span className="mono tiny" style={{ whiteSpace: "nowrap" }}>
                        {f.direction === "store" ? amountLabel(network, f.capacity ?? 0) : amountLabel(network, f.perDay)}
                        {real && ` · mesuré ${real.state}${real.unit ? ` ${real.unit}` : ""}`}
                        <button
                          type="button"
                          className="plan-x"
                          aria-label={`Enlever ${f.name}`}
                          disabled={busy}
                          onClick={() => run(() => api(`/api/homestead/plan/flux/${f.id}`, { method: "DELETE" }))}
                        >
                          ×
                        </button>
                      </span>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        );
      })}
      {networks.length > 1 && flows.length === 0 && <p className="tiny muted">Rien d&apos;estimé pour l&apos;instant.</p>}
      <details>
        <summary className="tiny">Ajouter une estimation</summary>
        <form
          className="stack"
          style={{ gap: 6, marginTop: 6 }}
          onSubmit={submitHandler(async (data, form) => {
            const ok = await run(() =>
              api("/api/homestead/plan/flux", {
                body: {
                  partId: part.id,
                  network,
                  direction: data.get("direction"),
                  name: name.trim(),
                  perDay: num(data, "perDay") ?? 0,
                  capacity: direction === "store" ? num(data, "capacity") : null,
                  haEntityId: str(data, "haEntityId"),
                },
              }),
            );
            if (ok) {
              form.reset();
              setName("");
              setSensor("");
            }
          })}
        >
          {view.meters.length > 0 ? (
            <label className="field">
              <span>Appareil de Home Assistant (facultatif)</span>
              <select className="select" name="haEntityId" value={sensor} onChange={(e) => pickSensor(e.target.value)}>
                <option value="">Aucun : une estimation seulement</option>
                {suggested.length > 0 && (
                  <optgroup label={`Conseillés pour : ${NETWORKS[network].label}`}>
                    {suggested.map((m) => (
                      <option key={m.entityId} value={m.entityId}>
                        {m.name} · {m.state} {m.unit}
                        {m.area ? ` · ${m.area}` : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
                {others.length > 0 && (
                  <optgroup label="Autres capteurs">
                    {others.map((m) => (
                      <option key={m.entityId} value={m.entityId}>
                        {m.name} · {m.state} {m.unit}
                        {m.area ? ` · ${m.area}` : ""}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </label>
          ) : null}
          <label className="field">
            <span>Nom</span>
            <input
              className="input"
              name="name"
              required
              maxLength={120}
              placeholder="Lampadaires de l'allée"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </label>
          <div className="form-grid">
            {networks.length > 1 && (
              <label className="field">
                <span>Réseau</span>
                <select className="select" name="network" value={network} onChange={(e) => setNetwork(e.target.value as Network)}>
                  {networks.map((n) => (
                    <option key={n} value={n}>
                      {NETWORKS[n].label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label className="field">
              <span>Sens</span>
              <select
                className="select"
                name="direction"
                value={direction}
                onChange={(e) => setDirection(e.target.value as typeof direction)}
              >
                {Object.entries(FLOW_DIRECTIONS).map(([id, text]) => (
                  <option key={id} value={id}>
                    {text}
                  </option>
                ))}
              </select>
            </label>
            {direction === "store" ? (
              <label className="field">
                <span>Capacité</span>
                <input className="input" name="capacity" inputMode="decimal" required />
              </label>
            ) : (
              <label className="field">
                <span>Par jour</span>
                <input className="input" name="perDay" inputMode="decimal" required />
              </label>
            )}
          </div>
          {view.meters.length === 0 && (
            <p className="tiny muted">
              Pour relier un compteur, branche-le d&apos;abord dans Home Assistant : il apparaît ici tout seul (
              <Link href="/maison#relier">comment faire</Link>).
            </p>
          )}
          <button type="submit" className="btn small" disabled={busy}>
            Ajouter
          </button>
        </form>
      </details>
    </div>
  );
}

function Care({ part, view, run, busy }: PaneProps) {
  const rules = view.rules.filter((r) => r.partId === part.id);
  const [trigger, setTrigger] = useState<"calendar" | "sensor">("calendar");
  const [action, setAction] = useState<"task" | "notify" | "service">("task");
  const automations = (part.haArea ? (view.entities[part.haArea] ?? []) : []).filter((e) => e.domain === "automation");
  return (
    <div className="stack" style={{ gap: 8 }}>
      {rules.length === 0 ? (
        <p className="tiny muted">Aucune condition d&apos;entretien.</p>
      ) : (
        <ul className="list" style={{ gap: 6 }}>
          {rules.map((r) => (
            <li key={r.id} className="stack" style={{ gap: 2 }}>
              <span className="row">
                <span>
                  {r.inAlarm && <span className="warn">Hors limites · </span>}
                  {r.title}
                </span>
                <span className="cluster" style={{ gap: 4 }}>
                  {r.trigger === "calendar" && (
                    <button
                      type="button"
                      className="btn small"
                      disabled={busy}
                      onClick={() => run(() => api(`/api/homestead/plan/entretien/${r.id}/fait`, { body: {} }), "C'est noté.")}
                    >
                      Fait
                    </button>
                  )}
                  <button
                    type="button"
                    className="plan-x"
                    aria-label={`Enlever la condition ${r.title}`}
                    disabled={busy}
                    onClick={() => run(() => api(`/api/homestead/plan/entretien/${r.id}`, { method: "DELETE" }))}
                  >
                    ×
                  </button>
                </span>
              </span>
              <span className="tiny muted">
                {r.trigger === "calendar"
                  ? `${cadenceLabel(r.everyDays ?? 7, r.months)}${r.lastDoneOn ? ` · fait le ${r.lastDoneOn}` : ""}`
                  : `${r.entityId} : ${rangeLabel(r.minValue, r.maxValue, r.unit ?? "")} · maintenant ${r.value ?? "inconnu"}`}
                {" · "}
                {r.action === "task" ? "crée une tâche" : r.action === "notify" ? "prévient" : `lance ${r.service}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {automations.length > 0 && (
        <div>
          <p className="tiny muted">Automatisations de Home Assistant dans cette zone</p>
          <ul className="list" style={{ gap: 4 }}>
            {automations.map((a) => (
              <li key={a.entityId} className="row">
                <span>{a.name}</span>
                <span className="tiny mono">{a.state === "on" ? "active" : "coupée"}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <details>
        <summary className="tiny">Ajouter une condition d&apos;entretien</summary>
        <form
          className="stack"
          style={{ gap: 6, marginTop: 6 }}
          onSubmit={submitHandler(async (data, form) => {
            const months = data.getAll("months").map(Number);
            const body =
              trigger === "calendar"
                ? { trigger, everyDays: num(data, "everyDays"), months }
                : { trigger, entityId: str(data, "entityId"), minValue: num(data, "minValue"), maxValue: num(data, "maxValue") };
            const ok = await run(() =>
              api("/api/homestead/plan/entretien", {
                body: {
                  partId: part.id,
                  title: data.get("title"),
                  action,
                  ...(action === "service" ? { service: str(data, "service"), targetEntity: str(data, "targetEntity") } : {}),
                  ...body,
                },
              }),
            );
            if (ok) form.reset();
          })}
        >
          <label className="field">
            <span>Quoi</span>
            <input className="input" name="title" required maxLength={200} placeholder="Nettoyer le skimmer" />
          </label>
          <label className="field">
            <span>Quand</span>
            <select className="select" value={trigger} onChange={(e) => setTrigger(e.target.value as typeof trigger)}>
              <option value="calendar">Au calendrier</option>
              <option value="sensor">Selon un capteur</option>
            </select>
          </label>
          {trigger === "calendar" ? (
            <>
              <label className="field">
                <span>Tous les … jours</span>
                <input className="input" name="everyDays" inputMode="numeric" required defaultValue="7" />
              </label>
              <fieldset className="plan-months">
                <legend className="tiny">Seulement ces mois (aucun = toute l&apos;année)</legend>
                {["janv", "févr", "mars", "avr", "mai", "juin", "juil", "août", "sept", "oct", "nov", "déc"].map((m, i) => (
                  <label key={m} className="tiny">
                    <input type="checkbox" name="months" value={i + 1} /> {m}
                  </label>
                ))}
              </fieldset>
            </>
          ) : (
            <>
              <label className="field">
                <span>Capteur</span>
                <input className="input" name="entityId" required placeholder="sensor.piscine_ph" pattern="[a-z0-9_]+\.[a-z0-9_]+" />
              </label>
              <div className="form-grid">
                <label className="field">
                  <span>Minimum</span>
                  <input className="input" name="minValue" inputMode="decimal" />
                </label>
                <label className="field">
                  <span>Maximum</span>
                  <input className="input" name="maxValue" inputMode="decimal" />
                </label>
              </div>
            </>
          )}
          <label className="field">
            <span>Alors</span>
            <select className="select" value={action} onChange={(e) => setAction(e.target.value as typeof action)}>
              <option value="task">Créer une tâche</option>
              <option value="notify">Me prévenir</option>
              <option value="service">Lancer un geste de Home Assistant</option>
            </select>
          </label>
          {action === "service" && (
            <div className="form-grid">
              <label className="field">
                <span>Geste</span>
                <input className="input" name="service" required placeholder="switch.turn_on" />
              </label>
              <label className="field">
                <span>Appareil</span>
                <input className="input" name="targetEntity" required placeholder="switch.pompe_piscine" />
              </label>
            </div>
          )}
          <button type="submit" className="btn small" disabled={busy}>
            Ajouter
          </button>
        </form>
      </details>
    </div>
  );
}

/** Gestes simples, vérifiés par le serveur comme sur la page Maison (jamais serrure, alarme ni porte). */
function gesturesOf(domain: string, state: string): { service: string; label: string }[] {
  if (["light", "switch", "fan", "input_boolean", "humidifier", "water_heater", "automation"].includes(domain)) {
    return [{ service: state === "on" ? "turn_off" : "turn_on", label: state === "on" ? "Éteindre" : "Allumer" }];
  }
  if (domain === "cover") {
    return [
      { service: "open_cover", label: "Ouvrir" },
      { service: "close_cover", label: "Fermer" },
    ];
  }
  if (domain === "script" || domain === "scene") return [{ service: "turn_on", label: "Lancer" }];
  return [];
}

function Actions({ part, view, run, busy }: PaneProps) {
  if (!part.haArea) {
    return (
      <p className="tiny muted">
        Relie cette partie à une zone de Home Assistant (en mode édition) pour voir ses appareils et les piloter.
      </p>
    );
  }
  const entities = (view.entities[part.haArea] ?? []).filter((e) => e.domain !== "automation");
  if (!entities.length) return <p className="tiny muted">Aucun appareil dans la zone « {part.haArea} ».</p>;
  return (
    <ul className="list" style={{ gap: 6 }}>
      {entities.map((e) => (
        <li key={e.entityId} className="row">
          <span>
            {e.name}{" "}
            <span className="tiny muted mono">
              {e.state}
              {e.unit ? ` ${e.unit}` : ""}
            </span>
          </span>
          {e.controllable && (
            <span className="cluster" style={{ gap: 4 }}>
              {gesturesOf(e.domain, e.state).map((g) => (
                <button
                  key={g.service}
                  type="button"
                  className="btn small"
                  disabled={busy}
                  aria-label={`${g.label} : ${e.name}`}
                  onClick={() => run(() => api("/api/maison/action", { body: { entityId: e.entityId, service: g.service } }))}
                >
                  {g.label}
                </button>
              ))}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

function Todo({ part, view, run, busy }: PaneProps) {
  if (!part.spaceId) return <p className="tiny muted">Cette partie n&apos;est pas planifiée.</p>;
  const steps = view.steps[part.spaceId] ?? [];
  const done = steps.filter((s) => s.status === "done").length;
  return (
    <div className="stack" style={{ gap: 8 }}>
      {steps.length === 0 ? (
        <p className="tiny muted">Aucune étape pour l&apos;instant.</p>
      ) : (
        <>
          <p className="tiny muted">
            {done} / {steps.length} faites
          </p>
          <ul className="list" style={{ gap: 4 }}>
            {steps.map((s) => (
              <li key={s.id} className="row">
                <span style={s.status === "done" ? { textDecoration: "line-through", color: "var(--muted)" } : undefined}>{s.title}</span>
                <span className="tiny mono">{s.dueOn ?? ""}</span>
              </li>
            ))}
          </ul>
        </>
      )}
      <div className="cluster" style={{ gap: 6 }}>
        {steps.length === 0 && (
          <button
            type="button"
            className="btn small"
            disabled={busy}
            onClick={() => run(() => api(`/api/homestead/plan/parties/${part.id}/etapes`, { body: {} }), "Étapes ajoutées.")}
          >
            Ajouter les étapes types
          </button>
        )}
        <Link className="lnk" href={`/homestead/espaces/${part.spaceId}`}>
          Gérer les étapes
        </Link>
      </div>
    </div>
  );
}

function Budget({ part }: PaneProps) {
  if (!part.space) return <p className="tiny muted">Cette partie n&apos;est pas planifiée.</p>;
  const { budgetCents, elementsCostCents, spentCents } = part.space;
  const left = budgetCents !== null ? budgetCents - spentCents : null;
  return (
    <div className="stack" style={{ gap: 8 }}>
      <ul className="list" style={{ gap: 4 }}>
        <li className="row">
          <span>Budget prévu</span>
          <span className="mono">{budgetCents !== null ? formatCents(budgetCents) : "—"}</span>
        </li>
        <li className="row">
          <span>Coût des éléments</span>
          <span className="mono">{formatCents(elementsCostCents)}</span>
        </li>
        <li className="row">
          <span>Déjà dépensé</span>
          <span className="mono">{formatCents(spentCents)}</span>
        </li>
        {left !== null && (
          <li className="row">
            <span>Reste</span>
            <span className={`mono${left < 0 ? " warn" : ""}`}>{formatCents(left)}</span>
          </li>
        )}
      </ul>
      {budgetCents !== null && budgetCents > 0 && (
        <div className="bar" role="img" aria-label={`${Math.round((spentCents / budgetCents) * 100)} % du budget dépensé`}>
          <span style={{ width: `${Math.min(100, (spentCents / budgetCents) * 100)}%` }} />
        </div>
      )}
      <Link className="lnk" href={`/homestead/espaces/${part.spaceId}`}>
        Budget et éléments de l&apos;espace
      </Link>
    </div>
  );
}

const FIND_STATUS_LABELS: Record<string, string> = {
  to_review: "à regarder",
  shortlisted: "retenu",
  chosen: "choisi",
  owned: "déjà à moi",
};

/** Trouvailles de l'espace (lot 11) : équipements, idées et liens qui lui sont rattachés. */
function Finds({ part, view }: PaneProps) {
  const finds = part.spaceId ? (view.finds[part.spaceId] ?? []) : [];
  const more = part.spaceId ? `/homestead/trouvailles?espace=${part.spaceId}` : "/homestead/trouvailles";
  return (
    <div className="stack" style={{ gap: 8 }}>
      {finds.length === 0 ? (
        <p className="tiny muted">Aucune trouvaille rattachée à cet espace.</p>
      ) : (
        <ul className="list" style={{ gap: 6 }}>
          {finds.slice(0, 12).map((f) => (
            <li key={f.id} className="row">
              <span style={{ minWidth: 0 }}>
                {f.url ? (
                  <a href={f.url} rel="noreferrer noopener" target="_blank">
                    {f.title}
                    <span className="sr"> (nouvel onglet)</span>
                  </a>
                ) : (
                  f.title
                )}
                {f.site && <span className="tiny muted"> · {f.site}</span>}
              </span>
              <span className="tiny muted">{FIND_STATUS_LABELS[f.status] ?? ""}</span>
            </li>
          ))}
        </ul>
      )}
      <Link className="lnk" href={more}>
        {finds.length > 12 ? `Les ${finds.length} trouvailles de l'espace` : "Trouvailles de l'espace"}
      </Link>
    </div>
  );
}

const MONTHS = ["J", "F", "M", "A", "M", "J", "J", "A", "S", "O", "N", "D"];

function Plants({ part, view }: PaneProps) {
  const plants = part.spaceId ? (view.plants[part.spaceId] ?? []) : [];
  const month = zonedParts(new Date()).month;
  if (!plants.length) {
    return (
      <p className="tiny muted">
        Aucune plante dans ce bac. Ajoute-les depuis le <Link href="/homestead/potager">potager</Link> en choisissant cet espace.
      </p>
    );
  }
  return (
    <ul className="list" style={{ gap: 6 }}>
      {plants.map((p) => {
        const now = p.harvest.includes(month)
          ? "à récolter"
          : p.plant.includes(month)
            ? "à planter"
            : p.sow.includes(month)
              ? "à semer"
              : null;
        return (
          <li key={p.id} className="stack" style={{ gap: 2 }}>
            <span className="row">
              <span>{p.name}</span>
              <span className="tiny muted">
                {label(PLANT_STATUSES, p.status)}
                {now && <b> · {now}</b>}
              </span>
            </span>
            <span className="plan-months-strip" aria-label={`Récolte : ${p.harvest.length ? p.harvest.join(", ") : "aucun mois"}`}>
              {MONTHS.map((m, i) => (
                <span
                  key={i}
                  data-sow={p.sow.includes(i + 1) || undefined}
                  data-harvest={p.harvest.includes(i + 1) || undefined}
                  aria-hidden="true"
                >
                  {m}
                </span>
              ))}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export const PANE_TITLES = PANES;
