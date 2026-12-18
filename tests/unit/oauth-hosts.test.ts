import { describe, expect, it } from "vitest";
import { OAUTH_PROVIDERS } from "@/connectors/oauth";
import { returnFailure } from "@/connectors/oauth-return";
import { AppError } from "@/lib/errors";
import { AUTHORIZE_HOSTS, checkAuthorizeUrl } from "@/lib/oauth-hosts";

/** Plan unique 06 : où « Brancher » peut envoyer le navigateur, et ce qu'un retour refusé dit à Alex. */
describe("checkAuthorizeUrl", () => {
  it("connaît les mêmes hôtes que les fournisseurs du serveur", () => {
    for (const [provider, host] of Object.entries(AUTHORIZE_HOSTS)) {
      expect(new URL(OAUTH_PROVIDERS[provider as keyof typeof AUTHORIZE_HOSTS].authorizeUrl).hostname).toBe(host);
    }
  });

  it("laisse partir chez le fournisseur choisi, en HTTPS", () => {
    const url = "https://accounts.google.com/o/oauth2/v2/auth?client_id=x&state=y";
    expect(checkAuthorizeUrl(url, "google")).toBe(url);
    expect(checkAuthorizeUrl("https://www.strava.com/oauth/authorize?x=1", "strava")).toMatch(/^https:\/\/www\.strava\.com\//);
  });

  it("refuse une adresse absente, illisible, en http, chez un autre ou avec identifiants", () => {
    expect(() => checkAuthorizeUrl(undefined, "google")).toThrow(
      "SYLAS n'a pas rendu l'adresse de Google : recharge la page, puis rebranche.",
    );
    expect(() => checkAuthorizeUrl("", "microsoft")).toThrow(/adresse de Microsoft/);
    expect(() => checkAuthorizeUrl("pas une adresse", "google")).toThrow(/illisible/);
    expect(() => checkAuthorizeUrl("http://accounts.google.com/x", "google")).toThrow(/pas la page de Google/);
    expect(() => checkAuthorizeUrl("https://login.microsoftonline.com/x", "google")).toThrow(/pas la page de Google/);
    expect(() => checkAuthorizeUrl("https://accounts.google.com.example.test/x", "google")).toThrow(/pas la page de Google/);
    expect(() => checkAuthorizeUrl("https://x:y@accounts.google.com/x", "google")).toThrow(/pas la page de Google/);
  });
});

describe("returnFailure", () => {
  it("dit quoi faire au lieu d'afficher un code", () => {
    expect(returnFailure(new AppError("RECENT_AUTH_REQUIRED"))).toEqual({
      message: "ta connexion à SYLAS a plus de 30 minutes : reconfirme ton identité ci-dessous, puis rebranche",
      reconfirm: true,
      expected: true,
    });
    expect(returnFailure(new AppError("UNAUTHENTICATED")).message).toBe("ta session SYLAS a expiré : reconnecte-toi, puis rebranche");
    expect(returnFailure(new AppError("SECURITY_SETUP_REQUIRED")).message).toMatch(/termine d'abord la sécurité/);
    expect(returnFailure(new AppError("INVALID_INPUT")).message).toBe("le branchement a échoué : rebranche");
    for (const code of ["RECENT_AUTH_REQUIRED", "UNAUTHENTICATED", "SECURITY_SETUP_REQUIRED", "FORBIDDEN"] as const) {
      expect(returnFailure(new AppError(code)).message).not.toContain(code);
    }
  });

  it("garde le message du cœur, et signale ce qui n'est pas une erreur attendue", () => {
    expect(returnFailure(new AppError("INVALID_INPUT", "accès refusé chez Google"))).toMatchObject({
      message: "accès refusé chez Google",
      reconfirm: false,
    });
    expect(returnFailure(new Error("panne réseau"))).toEqual({
      message: "le branchement a échoué : rebranche",
      reconfirm: false,
      expected: false,
    });
  });
});
