/**
 * Domaines de messagerie partagés par des inconnus (V7 M5) : une règle « tout le domaine » y viserait des milliers de
 * personnes sans rapport. Le classement avertit ; le blocage refuse. Fichier pur.
 */
const SHARED = new Set(
  (
    "gmail.com googlemail.com outlook.com outlook.be outlook.fr hotmail.com hotmail.be hotmail.fr live.com live.be live.fr msn.com " +
    "icloud.com me.com mac.com yahoo.com yahoo.fr yahoo.be ymail.com aol.com proton.me protonmail.com pm.me gmx.com gmx.net gmx.fr " +
    "skynet.be telenet.be proximus.be voo.be scarlet.be belgacom.net orange.fr wanadoo.fr free.fr laposte.net sfr.fr mail.com zoho.com"
  ).split(" "),
);

/** `domain` avec ou sans « @ ». */
export const isSharedDomain = (domain: string): boolean => SHARED.has(domain.replace(/^@/, "").toLowerCase());
