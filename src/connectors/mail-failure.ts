import { AppError } from "../lib/errors";
import { ConnectorAuthError } from "./types";
import { ApiStatusError } from "./http-json";

type Step = "application" | "autorisation" | "profil" | "enregistrement";

/** Le navigateur ne reçoit que des libellés fixes. Les réponses et les erreurs techniques peuvent contenir des secrets. */
export function mailFailure(provider: "google" | "microsoft", step: Step, error: unknown): AppError {
  if (error instanceof AppError) return error;
  const ms = provider === "microsoft";
  const name = ms ? "Outlook" : "Gmail";
  let hint: string;
  switch (step) {
    case "application":
      hint = "SYLAS ne peut pas lire la configuration. Vérifie l’application enregistrée.";
      break;
    case "autorisation":
      if (error instanceof ConnectorAuthError && error.message.includes("(invalid_client)")) {
        hint = ms
          ? "Microsoft refuse le client. Vérifie l’ID d’application, la valeur du secret et sa date de fin dans Entra."
          : "Google refuse le client. Vérifie l’identifiant et le secret du client Web.";
      } else if (error instanceof ConnectorAuthError && error.message.includes("(invalid_grant)")) {
        hint = "Code refusé. Relance le branchement dans un seul onglet et vérifie l’adresse de retour.";
      } else if (error instanceof Error && error.message.includes("(invalid_scope)")) {
        hint = "Autorisations refusées. Vérifie les permissions déléguées de l’application.";
      } else {
        hint = "Échange du code impossible. Vérifie la connexion du serveur au fournisseur puis réessaie.";
      }
      break;
    case "profil":
      if (error instanceof ConnectorAuthError)
        hint = ms
          ? "Accès au profil refusé. Vérifie User.Read dans Microsoft Graph et réautorise le compte personnel."
          : "Accès au profil Gmail refusé. Vérifie les autorisations puis réautorise la boîte.";
      else if (error instanceof ApiStatusError) hint = "Service indisponible (HTTP " + error.status + "). Réessaie plus tard.";
      else hint = "Impossible de lire l’adresse de la boîte. Vérifie le compte sélectionné et réessaie.";
      break;
    case "enregistrement":
      hint = "SYLAS n’a pas confirmé la sauvegarde. Vérifie les boîtes branchées et le service de stockage avant de réessayer.";
      break;
  }
  return new AppError("UNAVAILABLE", name + " · " + step + " — " + hint);
}
