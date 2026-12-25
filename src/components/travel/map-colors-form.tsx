"use client";

import { useState } from "react";
import type { MapPinStatus } from "@/domains/travel/map";
import {
  DEFAULT_MAP_COLORS,
  MAP_COLOR_LABELS,
  MAP_COLOR_TOKENS,
  MAP_COLORS,
  type MapColor,
  type MapColors,
} from "@/domains/travel/map-palette";
import { MAP_STATUSES } from "@/domains/travel/map-filter";
import { submitHandler } from "../forms";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * Couleurs de la carte (atlas, lot 11) : une couleur par statut, dans une
 * palette fermée. La forme du repère et son libellé ne changent pas : la
 * couleur n'est jamais le seul signe d'un statut. Deux statuts ne peuvent pas
 * avoir la même couleur ; le formulaire le dit avant d'envoyer.
 */
export function MapColorsForm({ colors, labels }: { colors: MapColors; labels: Record<MapPinStatus, string> }) {
  const action = useAction();
  const [draft, setDraft] = useState<MapColors>(colors);
  const taken = (status: MapPinStatus) => MAP_STATUSES.find((other) => other !== status && draft[other] === draft[status]);
  const clash = MAP_STATUSES.some((s) => taken(s));
  const changed = MAP_STATUSES.some((s) => draft[s] !== colors[s]);
  const original = MAP_STATUSES.every((s) => colors[s] === DEFAULT_MAP_COLORS[s]);

  const save = () =>
    action.run(() => api("/api/voyages/carte/couleurs", { method: "PUT", body: { colors: draft } }), "Couleurs enregistrées.");
  const reset = async () => {
    const done = await action.run(
      () => api("/api/voyages/carte/couleurs", { method: "PUT", body: { reset: true } }),
      "Couleurs d'origine remises.",
    );
    if (done) setDraft({ ...DEFAULT_MAP_COLORS });
  };

  return (
    <form className="stack" onSubmit={submitHandler(save)} aria-label="Couleurs de la carte">
      <div className="cluster" style={{ alignItems: "flex-end" }}>
        {MAP_STATUSES.map((status) => (
          <label key={status} className="field">
            <span>
              <span
                className="atlas-key"
                data-status={status}
                style={{
                  borderColor: `var(${MAP_COLOR_TOKENS[draft[status]]})`,
                  ...(status === "visited" || status === "confirmed" ? { background: `var(${MAP_COLOR_TOKENS[draft[status]]})` } : {}),
                }}
                aria-hidden="true"
              />{" "}
              {labels[status]}
            </span>
            <select
              className="select"
              value={draft[status]}
              aria-invalid={taken(status) ? true : undefined}
              onChange={(event) => setDraft({ ...draft, [status]: event.target.value as MapColor })}
            >
              {MAP_COLORS.map((color) => (
                <option key={color} value={color}>
                  {MAP_COLOR_LABELS[color]}
                </option>
              ))}
            </select>
          </label>
        ))}
      </div>
      {clash && (
        <p role="alert" className="tiny" style={{ margin: 0 }}>
          Deux statuts ont la même couleur : sur la carte, on ne les distinguerait plus. Choisis-en une autre.
        </p>
      )}
      <Feedback error={action.error} notice={action.notice} code={action.errorCode} />
      <div className="row" style={{ justifyContent: "flex-start", gap: 8 }}>
        <button type="submit" className="btn primary" disabled={action.busy || clash || !changed}>
          Enregistrer les couleurs
        </button>
        <button type="button" className="btn" disabled={action.busy || original} onClick={() => void reset()}>
          Couleurs d&apos;origine
        </button>
      </div>
      <p className="tiny soft" style={{ margin: 0 }}>
        La forme des repères ne change pas : plein pour un lieu visité, creux pour les autres. Le libellé et la légende disent toujours le
        statut ; la couleur ne fait que le doubler.
      </p>
    </form>
  );
}
