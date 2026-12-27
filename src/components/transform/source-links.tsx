import Link from "@/components/link";
import { sourcesOf } from "@/domains/transform/transform";
import { getPool } from "@/server/runtime";
import { formatDateTime } from "../format";

/**
 * Lien retour d'un élément né de « Transformer en… » (étape 10B) : la source et sa date, jamais son texte. Une page qui
 * montre déjà ses liens vers les mails ne demande que les messages. Rien à montrer : rien à l'écran.
 */
export async function SourceLinks({ itemId, only }: { itemId: string; only?: "messages" }) {
  const sources = (await sourcesOf(getPool(), itemId)).filter((s) => only !== "messages" || !s.mail);
  if (!sources.length) return null;
  return (
    <ul className="list" aria-label="Échange d'origine">
      {sources.map((s) => (
        <li key={s.href}>
          Créé depuis <Link href={s.href}>{s.label}</Link>
          <span className="tiny muted"> · {s.at ? formatDateTime(s.at) : "copie effacée"}</span>
        </li>
      ))}
    </ul>
  );
}
