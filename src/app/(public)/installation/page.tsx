import { redirect } from "next/navigation";
import { SetupForm } from "@/components/auth/setup-form";
import { ownerExists } from "@/lib/auth/owner";
import { setupToken } from "@/lib/env";
import { getPool } from "@/server/runtime";

export const metadata = { title: "Installation" };
// Jamais pré-rendue : l'état du compte change, et la CSP a besoin d'un nonce par requête.
export const dynamic = "force-dynamic";

/**
 * Première installation : création du compte du propriétaire, une seule fois,
 * avec le jeton SYLAS_SETUP_TOKEN. Dès qu'un compte existe, cette page renvoie
 * vers la connexion.
 */
export default async function SetupPage() {
  if (await ownerExists(getPool())) redirect("/connexion");
  const enabled = setupToken() !== undefined;
  return enabled ? (
    <SetupForm />
  ) : (
    <div className="alert" data-tone="warning" role="alert">
      Installation fermée : définir SYLAS_SETUP_TOKEN dans la configuration du serveur (voir docs/runbooks/installer-sur-le-nas.md), puis
      recharger cette page.
    </div>
  );
}
