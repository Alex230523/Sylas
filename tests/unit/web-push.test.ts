import { createDecipheriv, createECDH, hkdfSync, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { generateRequestDetails, generateVAPIDKeys } from "web-push";
import { WEB_PUSH_OPTIONS } from "@/lib/notifications/push";

/**
 * La bibliothèque Web Push (passée en version 4, ESM) chiffre bien un message
 * qu'un navigateur sait lire, avec les mêmes options que SYLAS. On joue le rôle
 * du navigateur : une paire de clés d'abonnement, puis le déchiffrement
 * aes128gcm de la RFC 8291. Aucun réseau.
 */

/** Déchiffre un corps aes128gcm (RFC 8188 et 8291) avec les clés de l'abonné. */
function decrypt(body: Buffer, ua: { privateKey: Buffer; publicKey: Buffer; auth: Buffer }): string {
  const salt = body.subarray(0, 16);
  const idLength = body[20]!;
  const asPublic = body.subarray(21, 21 + idLength);
  const ciphertext = body.subarray(21 + idLength);
  const ecdh = createECDH("prime256v1");
  ecdh.setPrivateKey(ua.privateKey);
  const shared = ecdh.computeSecret(asPublic);
  const keyInfo = Buffer.concat([Buffer.from("WebPush: info\0"), ua.publicKey, asPublic]);
  const ikm = Buffer.from(hkdfSync("sha256", shared, ua.auth, keyInfo, 32));
  const cek = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(hkdfSync("sha256", ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
  const decipher = createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(ciphertext.subarray(-16));
  const plain = Buffer.concat([decipher.update(ciphertext.subarray(0, -16)), decipher.final()]);
  // Le dernier enregistrement se termine par le délimiteur 0x02, suivi d'un éventuel remplissage.
  return plain.subarray(0, plain.lastIndexOf(2)).toString("utf8");
}

describe("Web Push (bibliothèque web-push)", () => {
  it("produit des clés VAPID au bon format", () => {
    const keys = generateVAPIDKeys();
    expect(Buffer.from(keys.publicKey, "base64url")).toHaveLength(65);
    expect(Buffer.from(keys.privateKey, "base64url")).toHaveLength(32);
  });

  it("chiffre un message que l'appareil abonné relit, signé par la clé VAPID", () => {
    const ua = createECDH("prime256v1");
    ua.generateKeys();
    const auth = randomBytes(16);
    const vapid = generateVAPIDKeys();
    const payload = JSON.stringify({ title: "Rappel fictif", href: "/agenda" });
    const request = generateRequestDetails(
      {
        endpoint: "https://push.example.test/abonnement-fictif",
        keys: { p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") },
      },
      payload,
      { ...WEB_PUSH_OPTIONS, vapidDetails: { subject: "mailto:alex@example.test", ...vapid } },
    );
    expect(request.method).toBe("POST");
    expect(request.headers).toMatchObject({ "Content-Encoding": "aes128gcm", TTL: 86400, Urgency: "high" });
    expect(String(request.headers.Authorization)).toMatch(new RegExp(`^vapid t=[\\w-]+\\.[\\w-]+\\.[\\w-]+, k=${vapid.publicKey}$`));
    expect(decrypt(Buffer.from(request.body!), { privateKey: ua.getPrivateKey(), publicKey: ua.getPublicKey(), auth })).toBe(payload);
  });
});
