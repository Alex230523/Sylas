import { describe, expect, it } from "vitest";
import { isSharedDomain } from "@/domains/mail/shared-domains";
import { parseUnsubscribe } from "@/domains/mail/unsubscribe";

const from = "infos@lettre.example.test";

describe("Se désabonner (V7 M6) : l'en-tête est écrit par l'expéditeur, il se relit avec méfiance", () => {
  it("lit le lien et l'adresse, et dit si le domaine n'est pas celui de l'expéditeur", () => {
    expect(parseUnsubscribe("<https://pages.example.test/stop?u=1>, <mailto:stop@example.test?subject=Stop%20moi>", from)).toEqual({
      link: { url: "https://pages.example.test/stop?u=1", host: "pages.example.test", foreign: false },
      mail: { to: "stop@example.test", subject: "Stop moi", body: "" },
    });
    expect(parseUnsubscribe("<https://routeur.autre.invalid/x>", from).link).toMatchObject({
      host: "routeur.autre.invalid",
      foreign: true,
    });
  });

  it("refuse http, javascript, un identifiant dans l'adresse et plusieurs destinataires", () => {
    for (const header of [
      "<http://example.test/stop>",
      "<javascript:alert(1)>",
      "<https://banque.test@pirate.invalid/>",
      "<https://localhost/stop>",
      "<mailto:a@example.test,b@example.test>",
      "<mailto:%zz>",
      "sans chevrons https://example.test",
    ])
      expect(parseUnsubscribe(header, from)).toEqual({ link: null, mail: null });
    expect(parseUnsubscribe(null, null)).toEqual({ link: null, mail: null });
  });

  it("ne laisse passer ni copie cachée ni retour à la ligne dans le mail préparé", () => {
    const { mail } = parseUnsubscribe("<mailto:stop@example.test?bcc=x@pirate.invalid&subject=a%0D%0ABcc:%20y@pirate.invalid>", from);
    expect(mail).toEqual({ to: "stop@example.test", subject: "a Bcc: y@pirate.invalid", body: "" });
  });

  it("reconnaît les domaines partagés", () => {
    expect([isSharedDomain("@gmail.com"), isSharedDomain("Skynet.be"), isSharedDomain("@club.example.test")]).toEqual([true, true, false]);
  });
});
