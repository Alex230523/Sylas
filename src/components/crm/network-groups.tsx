"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { Dimension, Importance } from "@/domains/crm/network";
import { api } from "../use-api";
import type { GraphGroup } from "./network-graph";

/**
 * V7 C10 : l'importance de chaque groupe pour Alex, dimension par dimension (personnelle, professionnelle, vie
 * actuelle). Indépendante du volume d'échanges et de la proximité de chaque personne ; elle change le trait de la
 * zone, rien d'autre.
 */
const DIMENSIONS: { id: Dimension; label: string }[] = [
  { id: "personnelle", label: "Personnelle" },
  { id: "professionnelle", label: "Professionnelle" },
  { id: "actuelle", label: "Vie actuelle" },
];

export function NetworkGroups({ groups }: { groups: GraphGroup[] }) {
  const router = useRouter();
  const [error, setError] = useState("");
  const save = async (group: string, dimension: Dimension, value: string) => {
    setError("");
    try {
      await api("/api/contacts/reseau/importance", { body: { group, dimension, importance: value || null } });
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    }
  };
  return (
    <div className="stack">
      <div className="table-wrap">
        <table className="table">
          <caption className="sr">Importance de chaque groupe pour toi</caption>
          <thead>
            <tr>
              <th scope="col">Groupe</th>
              {DIMENSIONS.map((d) => (
                <th key={d.id} scope="col">
                  {d.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {groups.map((g) => (
              <tr key={g.key}>
                <th scope="row">{g.label}</th>
                {DIMENSIONS.map((d) => (
                  <td key={d.id}>
                    <select
                      className="select"
                      aria-label={`Importance ${d.label.toLowerCase()} : ${g.label}`}
                      value={g.importance[d.id] ?? ""}
                      onChange={(e) => void save(g.key, d.id, e.target.value as Importance | "")}
                    >
                      <option value="">Non précisée</option>
                      <option value="majeur">Majeur</option>
                      <option value="habituel">Habituel</option>
                      <option value="peripherique">Périphérique</option>
                    </select>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
    </div>
  );
}
