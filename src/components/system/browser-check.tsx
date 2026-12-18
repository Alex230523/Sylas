"use client";

import { useEffect, useState } from "react";
import { StatusDot, type Status } from "@/components/hud";

/**
 * Ce que CE navigateur garde de SYLAS (plan unique, étape 05) : mode
 * d'affichage, service worker, copie hors ligne. Ouvrir la page dans Safari,
 * en navigation privée puis dans l'application installée, et comparer.
 *
 * Lecture seule, exprès : on ne désinscrit rien et on n'ouvre ni le cache ni
 * la base IndexedDB quand ils n'existent pas (les ouvrir les créerait), et on
 * ne lit jamais leur contenu, seulement leur présence et un nombre.
 */
type Row = { label: string; observed: string; status: Status };

const OFFLINE_NAME = "sylas-hors-ligne";

async function observe(): Promise<Row[]> {
  const nav = navigator as Navigator & { standalone?: boolean };
  const installed = window.matchMedia("(display-mode: standalone)").matches || nav.standalone === true;
  const rows: Row[] = [{ label: "Mode d'affichage", observed: installed ? "application installée" : "navigateur", status: "ok" }];

  if (!("serviceWorker" in navigator)) {
    // Safari en navigation privée n'a pas de service worker : ce n'est pas une panne.
    rows.push({ label: "Service worker", observed: "indisponible dans ce navigateur", status: "unknown" });
  } else {
    const registration = await navigator.serviceWorker.getRegistration("/").catch(() => undefined);
    if (!registration) {
      rows.push({ label: "Service worker", observed: "non installé (notifications et hors ligne coupés)", status: "unknown" });
    } else {
      const active = registration.active;
      const script = active ? new URL(active.scriptURL).pathname : "aucun actif";
      rows.push({
        label: "Service worker",
        observed: registration.waiting ? `${script} · une version plus récente attend` : `${script} · ${active?.state ?? "inactif"}`,
        // Une version qui attend ne prend la main qu'à la fermeture de tous les onglets de SYLAS.
        status: registration.waiting ? "warning" : active ? "ok" : "unknown",
      });
    }
  }

  if (!("caches" in window)) {
    rows.push({ label: "Page hors ligne en cache", observed: "cache indisponible", status: "unknown" });
  } else if (!(await caches.has(OFFLINE_NAME).catch(() => false))) {
    rows.push({ label: "Page hors ligne en cache", observed: "absente", status: "unknown" });
  } else {
    const count = (await (await caches.open(OFFLINE_NAME)).keys()).length;
    rows.push({ label: "Page hors ligne en cache", observed: `présente · ${count} fichier${count > 1 ? "s" : ""}`, status: "ok" });
  }

  const idb = indexedDB as IDBFactory & { databases?: () => Promise<{ name?: string }[]> };
  if (typeof idb.databases !== "function") {
    rows.push({ label: "Copie hors ligne (chiffrée)", observed: "non vérifiable ici", status: "unknown" });
  } else {
    const names = (await idb.databases().catch(() => [])).map((d) => d.name);
    rows.push({
      label: "Copie hors ligne (chiffrée)",
      observed: names.includes(OFFLINE_NAME) ? "présente" : "absente",
      status: names.includes(OFFLINE_NAME) ? "ok" : "unknown",
    });
  }
  return rows;
}

export function BrowserCheck() {
  const [rows, setRows] = useState<Row[] | null>(null);
  useEffect(() => {
    let alive = true;
    observe().then(
      (r) => alive && setRows(r),
      () => alive && setRows([{ label: "Ce navigateur", observed: "lecture impossible", status: "unknown" }]),
    );
    return () => {
      alive = false;
    };
  }, []);

  return (
    <ul className="list" style={{ gap: 10 }} aria-label="Ce navigateur" aria-busy={rows === null}>
      {(rows ?? [{ label: "Ce navigateur", observed: "lecture…", status: "unknown" as Status }]).map((r) => (
        <li key={r.label} className="row">
          <span>{r.label}</span>
          <span className="mono tiny" style={{ textAlign: "right" }}>
            <StatusDot status={r.status} label={r.observed} />
          </span>
        </li>
      ))}
    </ul>
  );
}
