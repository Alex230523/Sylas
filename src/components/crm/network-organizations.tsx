"use client";

import Link from "@/components/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import type { NetworkOrganization } from "@/domains/crm/network";
import { api } from "../use-api";
import styles from "./network.module.css";

const people = (n: number) => `${n} personne${n > 1 ? "s" : ""}`;

/**
 * Communication V7, étape 16F (C10) : montrer une organisation comme un groupe de la carte. Ses membres viennent des
 * fiches ; ils se changent là-bas, jamais ici, pour ne pas tenir deux listes.
 */
export function NetworkOrganizations({ organizations }: { organizations: NetworkOrganization[] }) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState<{ text: string; undo?: () => void } | null>(null);
  const shown = organizations.filter((o) => o.onNetwork);
  const others = organizations.filter((o) => !o.onNetwork);

  const show = async (organization: { id: string; name: string }, onNetwork: boolean, undoing = false) => {
    setBusy(true);
    setError("");
    setNotice(null);
    try {
      await api("/api/contacts/reseau/organisations", { body: { organizationId: organization.id, onNetwork } });
      setNotice(
        undoing
          ? { text: "Annulé." }
          : {
              text: onNetwork ? `« ${organization.name} » est sur la carte.` : `« ${organization.name} » n'est plus sur la carte.`,
              undo: () => void show(organization, !onNetwork, true),
            },
      );
      router.refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className={`stack ${styles.organizations}`} aria-labelledby="organisations-reseau">
      <h3 id="organisations-reseau" className="lbl tiny">
        <span>Organisations sur la carte</span> <b>{shown.length}</b>
      </h3>
      {organizations.length === 0 ? (
        <p className="tiny muted">Aucune fiche n&apos;a d&apos;organisation pour l&apos;instant.</p>
      ) : (
        <p className="tiny soft">Une organisation peut avoir sa zone, comme un groupe. Ses membres sont ceux de tes fiches.</p>
      )}
      {others.length > 0 && (
        <form
          className={`cluster ${styles.filters}`}
          aria-label="Montrer une organisation"
          onSubmit={(e) => {
            e.preventDefault();
            const id = String(new FormData(e.currentTarget).get("organisation") ?? "");
            const organization = others.find((o) => o.id === id);
            if (organization) void show(organization, true);
          }}
        >
          <label className="field">
            <span>Organisation à montrer</span>
            <select className="select" name="organisation">
              {others.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.name} ({people(o.members.length)})
                </option>
              ))}
            </select>
          </label>
          <button type="submit" className="btn" disabled={busy}>
            Montrer l&apos;organisation
          </button>
        </form>
      )}
      {error && (
        <p role="alert" className="alert" data-tone="critical">
          {error}
        </p>
      )}
      <p role="status" className="tiny">
        {notice?.text}{" "}
        {notice?.undo && (
          <button type="button" className="btn small" disabled={busy} onClick={notice.undo}>
            Annuler
          </button>
        )}
      </p>
      {shown.length > 0 && (
        <ul className="list" aria-label="Organisations sur la carte">
          {shown.map((o) => {
            const drawn = o.members.filter((m) => m.shown).length;
            return (
              <li key={o.id} className="row">
                <span>
                  <Link href={`/contacts/organisations/${o.id}`}>{o.name}</Link>
                  <span className="tiny muted">
                    {" "}
                    · {people(o.members.length)}
                    {drawn < o.members.length && `, dont ${drawn} sur la carte`}
                  </span>
                </span>
                <button type="button" className="btn small" disabled={busy} onClick={() => void show(o, false)}>
                  Retirer<span className="sr"> {o.name}</span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
