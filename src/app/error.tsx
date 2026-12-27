"use client";

import { ErrorScreen } from "@/components/shell/error-screen";

/**
 * Erreur hors des coquilles (page hors ligne, ou la mise en page d'un espace qui échoue) : l'écran d'erreur
 * seul, centré. Les espaces ont le leur (`(owner)/error.tsx`…), qui garde le menu.
 */
export default function RootError({ error, retry }: { error: unknown; retry: () => void }) {
  return <ErrorScreen error={error} retry={retry} standalone />;
}
