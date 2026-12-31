"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import Link from "@/components/link";
import { api } from "../use-api";

/**
 * « Ce qui n'est pas passé » (29/12/2026) : une ligne par source en échec, avec le geste qui la rattrape.
 * « Relancer » dépose une demande : le worker reprend à son curseur dans la minute.
 */
export type MissedLine = {
  id: string;
  label: string;
  tone: "critical" | "warning";
  detail: string;
  /** « depuis hier 22:14 », déjà mis en forme à Bruxelles par la page. */
  since: string | null;
  action: "sync" | "reauth" | "mac" | "iphone";
  connectorId?: string;
  pending?: boolean;
};

const ELSEWHERE = {
  reauth: { href: "/connecteurs#t-configured", label: "Réautoriser", note: "Ouvre le connecteur et refais l'autorisation." },
  mac: {
    href: "/reglages/messages#releve",
    label: "Voir l'état de la relève",
    note: "C'est le Mac qui envoie : la relève reprend seule où elle s'était arrêtée, rien n'est sauté. Arrêtée : rouvre Beeper et réveille le Mac. Un trou malgré tout : demande un rattrapage sur cette page.",
  },
  iphone: {
    href: "/reglages/sport",
    label: "Voir le geste sur l'iPhone",
    note: "C'est l'iPhone qui envoie : dans Health Auto Export, « Exporter maintenant » sur les jours qui manquent. Un renvoi ne double rien.",
  },
} as const;

export function MissedList({ lines }: { lines: MissedLine[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState<string | null>(null);
  const [asked, setAsked] = useState<Set<string>>(new Set());
  const [error, setError] = useState("");
  const syncable = lines.filter((l) => l.action === "sync");

  const run = async (key: string, ids: string[], work: () => Promise<unknown>) => {
    setBusy(key);
    setError("");
    try {
      await work();
      setAsked((before) => new Set([...before, ...ids]));
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="stack">
      <ul className="list missed-list">
        {lines.map((l) => {
          const pending = l.pending || asked.has(l.id);
          const elsewhere = l.action === "sync" ? null : ELSEWHERE[l.action];
          return (
            <li key={l.id} className="row" style={{ flexWrap: "wrap", alignItems: "flex-start" }}>
              <span style={{ flex: "1 1 260px", minWidth: 0 }}>
                <b className={l.tone === "critical" ? "warn" : undefined}>{l.label}</b>
                <span className="tiny muted">{l.since ? ` · dernière réussite ${l.since}` : " · jamais réussi"}</span>
                <br />
                <span className="tiny">{l.detail}</span>
                {elsewhere && (
                  <>
                    <br />
                    <span className="tiny soft">{elsewhere.note}</span>
                  </>
                )}
                {pending && (
                  <>
                    <br />
                    <span className="tiny soft" role="status">
                      Relance demandée : SYLAS s&apos;en charge dans la minute et reprend où il s&apos;était arrêté.
                    </span>
                  </>
                )}
              </span>
              {l.action === "sync" && l.connectorId ? (
                <button
                  type="button"
                  className="btn"
                  disabled={busy !== null || pending}
                  aria-label={`Relancer ${l.label}`}
                  onClick={() => run(l.id, [l.id], () => api(`/api/connectors/${l.connectorId}/sync`, { body: {} }))}
                >
                  Relancer
                </button>
              ) : (
                elsewhere && (
                  <Link className="btn" href={elsewhere.href} aria-label={`${elsewhere.label} : ${l.label}`}>
                    {elsewhere.label}
                  </Link>
                )
              )}
            </li>
          );
        })}
      </ul>
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
      {syncable.length > 1 && (
        <div className="cluster" style={{ alignItems: "center" }}>
          <button
            type="button"
            className="btn"
            disabled={busy !== null || syncable.every((l) => l.pending || asked.has(l.id))}
            onClick={() =>
              run(
                "all",
                syncable.map((l) => l.id),
                () => api("/api/connectors/relancer", { body: {} }),
              )
            }
          >
            Tout relancer
          </button>
          <span className="tiny soft">Relance ce qui peut l&apos;être d&apos;ici ; le reste attend un geste de ta part.</span>
        </div>
      )}
    </div>
  );
}
