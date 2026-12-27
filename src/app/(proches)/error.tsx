"use client";

import { ErrorScreen } from "@/components/shell/error-screen";

/** Une page de l'espace des proches qui échoue : l'écran d'erreur sous l'en-tête de l'espace. */
export default function MembersError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} />;
}
