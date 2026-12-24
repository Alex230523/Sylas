"use client";

import { useState } from "react";
import type { ChannelStats, RelationStats } from "@/domains/crm/relation-stats";
import { formatDateTime, formatDayYear } from "../format";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import styles from "./person-details.module.css";

type Wire<T> = T extends Date ? string : T extends (infer U)[] ? Wire<U>[] : T extends object ? { [K in keyof T]: Wire<T[K]> } : T;
type Stats = Wire<RelationStats>;
const LABEL: Record<ChannelStats["channel"], string> = { mail: "Mails", message: "Messages directs", call: "Appels notés" };
const day = (value: string | null) =>
  value ? formatDayYear(new Date(value).toLocaleDateString("sv-SE", { timeZone: "Europe/Brussels" })) : "—";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n > 1 ? many : one}`;

/** Repères de relation (V7, choix 32) : fermés par défaut, comptés à l'ouverture. Des faits, jamais une note. */
export function RelationStatsPanel({ personId }: { personId: string }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const { busy, error, notice, run } = useAction();
  const load = () =>
    run(
      async () => {
        setStats(await api<Stats>(`/api/people/${personId}/statistiques`));
      },
      "",
      { refresh: false },
    );
  return (
    <details onToggle={(event) => event.currentTarget.open && !stats && !busy && void load()}>
      <summary className={styles.summary}>Statistiques de relation</summary>
      <div className="stack" aria-busy={busy}>
        <Feedback error={error} notice={notice} />
        {error && (
          <div>
            <button type="button" className="btn small" onClick={() => void load()}>
              Réessayer
            </button>
          </div>
        )}
        {stats && (
          <>
            <ul className={styles.rows} aria-label="Repères">
              <li className={styles.row}>
                <span className={styles.label}>Dernier contact</span>
                <span>
                  {stats.lastContact
                    ? `${formatDateTime(new Date(stats.lastContact))} (${stats.daysSince === 0 ? "aujourd'hui" : `il y a ${plural(stats.daysSince!, "jour")}`})`
                    : "aucun connu"}
                </span>
              </li>
              <li className={styles.row}>
                <span className={styles.label}>Fréquence, douze derniers mois</span>
                <span>{plural(stats.activeDays, "jour avec un contact", "jours avec un contact")}</span>
              </li>
              <li className={styles.row}>
                <span className={styles.label}>Rencontres et rendez-vous</span>
                <span>
                  {plural(stats.meetings.met, "rencontre confirmée", "rencontres confirmées")},{" "}
                  {plural(stats.meetings.planned, "rendez-vous non confirmé", "rendez-vous non confirmés")}
                </span>
              </li>
              <li className={styles.row}>
                <span className={styles.label}>Réponses en attente</span>
                <span>
                  {stats.waiting.fromThem} de sa part (mails suivis), {stats.waiting.fromMe} de la tienne (dernier message reçu)
                </span>
              </li>
              <li className={styles.row}>
                <span className={styles.label}>Période observée</span>
                <span>{stats.since ? `depuis le ${day(stats.since)}` : "aucune trace"}</span>
              </li>
            </ul>
            <div className={styles.scroll} tabIndex={0} role="region" aria-label="Échanges par canal">
              <table className={styles.table}>
                <thead>
                  <tr>
                    <th scope="col">Canal</th>
                    <th scope="col" className={styles.number}>
                      Reçus
                    </th>
                    <th scope="col" className={styles.number}>
                      Envoyés
                    </th>
                    <th scope="col">Du</th>
                    <th scope="col">Au</th>
                  </tr>
                </thead>
                <tbody>
                  {stats.channels.map((c) => (
                    <tr key={c.channel}>
                      <th scope="row">
                        {LABEL[c.channel]}
                        {c.platforms.length > 0 && <span className="tiny muted"> · {c.platforms.join(", ")}</span>}
                        {c.channel !== "mail" && c.total > c.received + c.sent && (
                          <span className="tiny muted">
                            {" "}
                            · {plural(c.total - c.received - c.sent, "noté à la main", "notés à la main")}
                          </span>
                        )}
                      </th>
                      <td className={styles.number}>{c.channel === "call" ? "—" : c.received}</td>
                      <td className={styles.number}>{c.channel === "call" ? "—" : c.sent}</td>
                      <td>{day(c.first)}</td>
                      <td>{day(c.last)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <section aria-labelledby="stats-limites">
              <h3 id="stats-limites" className="lbl tiny">
                Ce qui n&apos;est pas complet
              </h3>
              <ul className="tiny muted">
                {stats.gaps.map((g) => (
                  <li key={g}>{g}</li>
                ))}
                <li>Newsletters et notifications automatiques : écartées.</li>
              </ul>
            </section>
            <p className="tiny muted">Ces repères ne changent ni les étiquettes, ni la proximité.</p>
          </>
        )}
      </div>
    </details>
  );
}
