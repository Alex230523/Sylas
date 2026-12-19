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
  const failure = new AppError("UNAVAILABLE", name + " · " + step + " — " + hint);
  // Gardée pour le journal du serveur (voir failureDiagnostic), jamais pour le navigateur.
  failure.cause = error;
  return failure;
}

/**
 * Ce que le journal du serveur peut retenir d'un échec de branchement : la classe de l'erreur, un
 * statut HTTP et un code OAuth (« invalid_client »…). Jamais le message : une réponse de fournisseur
 * peut contenir un code, un jeton ou une adresse.
 */
export function failureDiagnostic(error: unknown): { type: string; status?: number; code?: string } | null {
  const cause = error instanceof AppError ? error.cause : error;
  if (cause === undefined) return null;
  const diagnostic: { type: string; status?: number; code?: string } = {
    type: cause instanceof Error ? cause.constructor.name : typeof cause,
  };
  if (cause instanceof ApiStatusError) diagnostic.status = cause.status;
  const code = cause instanceof Error ? /\(([a-z_]{3,40})\)/.exec(cause.message)?.[1] : undefined;
  if (code) diagnostic.code = code;
  return diagnostic;
}
