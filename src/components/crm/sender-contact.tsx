"use client";

import { useRouter } from "next/navigation";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";

/**
 * « Ajouter aux contacts » depuis un mail dont l'expéditeur n'est pas encore
 * dans le CRM : nom et adresse repris du mail, fiche créée (dans iCloud si un
 * carnet modifiable existe), puis ouverte pour la compléter.
 */
export function AddSenderToContacts({ name, address }: { name: string | null; address: string }) {
  const { busy, error, run } = useAction();
  const router = useRouter();
  const parts = (name ?? "").replace(/["']/g, "").trim().split(/\s+/).filter(Boolean);
  const givenName = parts.length > 1 ? parts.slice(0, -1).join(" ") : (parts[0] ?? null);
  const familyName = parts.length > 1 ? parts.at(-1)! : null;
  return (
    <span className="cluster">
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={async () => {
          let id = "";
          const ok = await run(async () => {
            const created = await api<{ person: { id: string } }>("/api/people", {
              body: { givenName, familyName, emails: [{ label: null, value: address }] },
            });
            id = created.person.id;
          });
          if (ok) router.push(`/contacts/${id}`);
        }}
      >
        Ajouter aux contacts
      </button>
      <Feedback error={error} />
    </span>
  );
}
