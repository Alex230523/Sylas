import { describe, expect, it } from "vitest";
import { davAuthHeaders } from "@/connectors/caldav/remote";
import { googleConnectorId } from "@/connectors/google-accounts";
import { googleCalDavUrl } from "@/connectors/google-caldav";
import { GOOGLE_SCOPES, pendingAccountSchema } from "@/connectors/oauth";

describe("Google Agenda (lot 20)", () => {
  it("ouvre CalDAV avec un jeton (Bearer) ou un mot de passe d'application (Basic)", () => {
    expect(davAuthHeaders({ serverUrl: "https://x.example.test/", accessToken: "jeton-e2e" })).toEqual({
      authorization: "Bearer jeton-e2e",
    });
    const basic = davAuthHeaders({ serverUrl: "https://x.example.test/", username: "alex@example.test", password: "abcd" });
    expect(Object.values(basic)[0]).toBe(`Basic ${Buffer.from("alex@example.test:abcd").toString("base64")}`);
  });

  it("ne demande aux agendas et aux contacts que leurs portées, jamais celles des mails", () => {
    for (const purpose of ["calendar", "contacts"] as const) {
      expect(GOOGLE_SCOPES[purpose].some((s) => s.includes("gmail"))).toBe(false);
      expect(GOOGLE_SCOPES[purpose]).toContain("https://www.googleapis.com/auth/userinfo.email");
    }
  });

  it("lit une demande d'avant le lot 20 comme une boîte mail", () => {
    expect(pendingAccountSchema.parse({ label: "Gmail", contextId: null }).purpose).toBe("mail");
  });

  it("tire l'adresse de découverte et l'identifiant du connecteur de l'adresse du compte", () => {
    expect(googleCalDavUrl("alex+club@example.test")).toBe(
      "https://apidata.googleusercontent.com/caldav/v2/alex%2Bclub%40example.test/user",
    );
    expect(googleConnectorId("gcal", "Alex.Agenda@Example.test")).toBe("gcal-alex-agenda-example-test");
  });
});
