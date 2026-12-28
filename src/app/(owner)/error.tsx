"use client";

import { ErrorScreen } from "@/components/shell/error-screen";

/** Une page d'Alex qui échoue : l'écran d'erreur à la place du contenu, le menu reste pour aller ailleurs. */
export default function OwnerError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} />;
}
