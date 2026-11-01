import { redirect } from "next/navigation";
import { SignIn } from "@/components/auth/sign-in";
import { ownerExists } from "@/lib/auth/owner";
import { getPool } from "@/server/runtime";
import { getOwnerSession } from "@/server/session";

export const metadata = { title: "Connexion" };
// Jamais pré-rendue : l'état du compte change, et la CSP a besoin d'un nonce par requête.
export const dynamic = "force-dynamic";

/** Connexion : passkey d'abord, mot de passe + code TOTP en secours. */
export default async function SignInPage() {
  if (!(await ownerExists(getPool()))) redirect("/installation");
  if (await getOwnerSession()) redirect("/");
  return <SignIn />;
}
