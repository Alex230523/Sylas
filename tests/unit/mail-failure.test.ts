import { describe, expect, it } from "vitest";
import { failureDiagnostic, mailFailure } from "@/connectors/mail-failure";
import { ConnectorAuthError } from "@/connectors/types";
import { ApiStatusError, createBearerFetch } from "@/connectors/http-json";
import { AppError } from "@/lib/errors";

describe("Diagnostic du branchement des mails", () => {
  it.each(["application", "autorisation", "profil", "enregistrement"] as const)("identifie %s sans détail privé", (step) => {
    const message = mailFailure("microsoft", step, new Error("contenu confidentiel")).message;
    expect(message).toContain("Outlook · " + step);
    expect(message).not.toContain("confidentiel");
    expect(message.length).toBeLessThan(200);
  });
  it("distingue client refusé, code refusé et accès au profil", () => {
    expect(mailFailure("microsoft", "autorisation", new ConnectorAuthError("(invalid_client)")).message).toContain("Entra");
    expect(mailFailure("microsoft", "autorisation", new ConnectorAuthError("(invalid_grant)")).message).toContain("Code refusé");
    expect(mailFailure("microsoft", "profil", new ConnectorAuthError("refus")).message).toContain("User.Read");
    expect(mailFailure("google", "profil", new ApiStatusError("privé", 503)).message).toContain("HTTP 503");
  });
  it("garde pour le journal la classe, le statut et le code OAuth, jamais le message", () => {
    const secret = "code=4/0AbCdEf jeton";
    expect(failureDiagnostic(mailFailure("microsoft", "autorisation", new ConnectorAuthError(`(invalid_client) ${secret}`)))).toEqual({
      type: "ConnectorAuthError",
      code: "invalid_client",
    });
    expect(failureDiagnostic(mailFailure("google", "profil", new ApiStatusError(secret, 503)))).toEqual({
      type: "ApiStatusError",
      status: 503,
    });
    expect(JSON.stringify(failureDiagnostic(mailFailure("google", "enregistrement", new Error(secret))))).not.toContain("jeton");
    expect(failureDiagnostic(new AppError("CONFLICT", "déjà relié"))).toBeNull();
  });
  it("préserve les erreurs applicatives déjà explicites", () => {
    const error = new AppError("RECENT_AUTH_REQUIRED");
    expect(mailFailure("google", "application", error)).toBe(error);
  });
  it("distingue le 403 de débit Gmail des permissions manquantes", async () => {
    const read = (reason: string) =>
      createBearerFetch({
        service: "Gmail",
        baseUrl: "https://example.test",
        maxAttempts: 1,
        getToken: async () => "test",
        fetch: async () => Response.json({ error: { errors: [{ reason }] } }, { status: 403 }),
      })("/profile");
    await expect(read("userRateLimitExceeded")).rejects.toThrow("Gmail indisponible (HTTP 403)");
    await expect(read("insufficientPermissions")).rejects.toBeInstanceOf(ConnectorAuthError);
  });
});
