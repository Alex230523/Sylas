"use client";

import Link from "@/components/link";
import type { RemarkKey } from "@/domains/assistant/remarks";
import { Feedback, useAction } from "../use-action";
import { api } from "../use-api";
import { useLeavingRow } from "../use-leaving-row";

/**
 * Accepter ou écarter une remarque de SYLAS (plan unique 11). Accepter mène à
 * l'endroit où agir ; écarter la fait disparaître jusqu'à demain, sur tous les
 * appareils (`cockpit.remark.dismiss`).
 */
export function RemarkActions({
  remark,
  label,
  accept,
  dismiss,
}: {
  remark: RemarkKey;
  label: string;
  accept: { label: string; href: string };
  dismiss: string;
}) {
  const { busy, error, run } = useAction();
  const leave = useLeavingRow(busy);
  return (
    <span className="cluster remark-actions">
      <Link className="btn small primary" href={accept.href}>
        {accept.label}
        <span className="sr"> : {label}</span>
      </Link>
      <button
        type="button"
        className="btn small"
        disabled={busy}
        onClick={(event) => {
          leave(event.currentTarget);
          void run(() => api("/api/aujourdhui/remarques", { body: { remark } }));
        }}
      >
        {dismiss}
        <span className="sr"> : {label}</span>
      </button>
      <Feedback error={error} />
    </span>
  );
}
