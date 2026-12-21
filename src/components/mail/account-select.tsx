"use client";

import { useRouter } from "next/navigation";

/** « Tous les comptes » ou un compte (V7 M5) : change la portée de toutes les vues, sans perdre la vue courante. */
export function AccountSelect({
  accounts,
  current,
  hrefs,
}: {
  accounts: { id: string; label: string }[];
  current: string | null;
  /** L'adresse de la vue courante pour chaque choix (« » = tous les comptes). */
  hrefs: Record<string, string>;
}) {
  const router = useRouter();
  return (
    <label className="field mail-account-select">
      <span className="sr">Compte</span>
      <select className="select" value={current ?? ""} onChange={(event) => router.push(hrefs[event.target.value] ?? "/mails")}>
        <option value="">Tous les comptes</option>
        {accounts.map((a) => (
          <option key={a.id} value={a.id}>
            {a.label}
          </option>
        ))}
      </select>
    </label>
  );
}
