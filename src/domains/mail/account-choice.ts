import { z } from "zod";
import type { Queryable } from "../../lib/db";

/**
 * Le compte d'envoi proposé pour une nouvelle rédaction (Communication V7, M11) : selon le projet (le compte rattaché
 * au projet, sinon celui qui en porte le plus de mails) et selon les destinataires (le compte qui échange le plus
 * avec eux). Quand les deux désignent des comptes différents, aucun n'est choisi en silence : l'écran demande. Une
 * sélection faite à la main par Alex n'est jamais remplacée (c'est l'écran qui le garantit). Tout se calcule dans
 * SYLAS, sans service extérieur.
 */
export type AccountUsage = { connectorId: string; count: number };
export type AccountChoice = {
  /** Le compte proposé, ou null (rien de parlant, ou conflit). */
  suggested: string | null;
  reason: string | null;
  /** Conflit : les comptes en lice et pourquoi chacun ; l'écran fait choisir. */
  conflict: { connectorId: string; reason: string }[];
  /** Mails du projet par compte : sert au contrôle « compte inhabituel pour le projet ». */
  projectUsage: AccountUsage[];
};

/** Il faut au moins deux mails pour qu'un usage compte (un mail isolé ne fait pas une habitude). */
export const USAGE_MIN = 2;

const top = (usage: AccountUsage[]) => {
  const sorted = [...usage].sort((a, b) => b.count - a.count || a.connectorId.localeCompare(b.connectorId));
  return sorted[0] && sorted[0].count >= USAGE_MIN ? sorted[0] : null;
};

/** La décision, pure : compte du projet, usage du projet, usage des destinataires. */
export function chooseAccount(input: {
  enabled: string[];
  projectAccount: string | null;
  projectUsage: AccountUsage[];
  recipientUsage: AccountUsage[];
}): AccountChoice {
  const ok = (u: AccountUsage[]) => u.filter((x) => input.enabled.includes(x.connectorId));
  const byProject =
    input.projectAccount && input.enabled.includes(input.projectAccount)
      ? { connectorId: input.projectAccount, reason: "Compte rattaché à ce projet" }
      : (() => {
          const t = top(ok(input.projectUsage));
          return t ? { connectorId: t.connectorId, reason: `Compte habituel de ce projet (${t.count} mails)` } : null;
        })();
  const r = top(ok(input.recipientUsage));
  const byRecipients = r ? { connectorId: r.connectorId, reason: `Compte habituel avec ces destinataires (${r.count} mails)` } : null;
  const base = { projectUsage: input.projectUsage };
  if (byProject && byRecipients && byProject.connectorId !== byRecipients.connectorId)
    return { ...base, suggested: null, reason: null, conflict: [byProject, byRecipients] };
  const pick = byProject ?? byRecipients;
  return { ...base, suggested: pick?.connectorId ?? null, reason: pick?.reason ?? null, conflict: [] };
}

export const accountChoiceQuery = z.strictObject({
  contextId: z.string().max(64).nullish(),
  addresses: z.array(z.email().max(320)).max(50).default([]),
});

export async function suggestAccount(db: Queryable, input: z.input<typeof accountChoiceQuery>): Promise<AccountChoice> {
  const data = accountChoiceQuery.parse(input);
  const accounts = (
    await db.query<{ id: string; context_id: string | null }>(
      `SELECT id, context_id FROM connectors WHERE kind IN ('gmail', 'outlook-graph') AND enabled ORDER BY label`,
    )
  ).rows;
  const enabled = accounts.map((a) => a.id);
  let projectUsage: AccountUsage[] = [];
  let projectAccount: string | null = null;
  if (data.contextId) {
    projectAccount = accounts.find((a) => a.context_id === data.contextId)?.id ?? null;
    projectUsage = (
      await db.query<{ connector_id: string; n: number }>(
        `SELECT connector_id, sum(n)::int AS n FROM (
           SELECT m.connector_id, count(*) AS n FROM mail_messages m JOIN items i ON i.id = m.item_id
            WHERE i.context_id = $1 AND i.archived_at IS NULL GROUP BY 1
           UNION ALL
           SELECT d.connector_id, count(*) FROM mail_drafts d WHERE d.context_id = $1 AND d.status = 'sent' AND d.connector_id IS NOT NULL
            GROUP BY 1
         ) u GROUP BY 1`,
        [data.contextId],
      )
    ).rows.map((r) => ({ connectorId: r.connector_id, count: r.n }));
  }
  let recipientUsage: AccountUsage[] = [];
  const addresses = data.addresses.map((a) => a.toLowerCase());
  if (addresses.length) {
    recipientUsage = (
      await db.query<{ connector_id: string; n: number }>(
        `SELECT m.connector_id, count(*)::int AS n FROM mail_messages m
          WHERE lower(m.from_address) = ANY($1)
             OR EXISTS (SELECT 1 FROM jsonb_array_elements(m.to_addresses || m.cc_addresses) t WHERE lower(t->>'address') = ANY($1))
          GROUP BY 1`,
        [addresses],
      )
    ).rows.map((r) => ({ connectorId: r.connector_id, count: r.n }));
  }
  return chooseAccount({ enabled, projectAccount, projectUsage, recipientUsage });
}
