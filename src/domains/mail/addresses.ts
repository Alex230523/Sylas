import type { MailAddress } from "./message";

/**
 * Adresses et en-têtes de mail (RFC 5322 et RFC 2047), sans dépendance :
 * lecture des listes d'adresses (« "Dupont, Paul" <paul@example.test>, … »),
 * décodage des mots encodés (=?utf-8?B?…?=) et encodage pour un envoi.
 * Fichier pur.
 */
const ENCODED_WORD = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;

/** Décode les mots encodés d'un en-tête (sujet, nom d'expéditeur). */
export function decodeEncodedWords(value: string): string {
  // Deux mots encodés séparés seulement par des blancs se collent (RFC 2047 § 6.2).
  const joined = value.replace(/(\?=)\s+(=\?)/g, "$1$2");
  return joined.replace(ENCODED_WORD, (match, charset: string, encoding: string, text: string) => {
    try {
      const bytes =
        encoding.toUpperCase() === "B"
          ? Buffer.from(text, "base64")
          : Buffer.from(
              text.replace(/_/g, " ").replace(/=([0-9A-Fa-f]{2})/g, (_m, hex: string) => String.fromCharCode(parseInt(hex, 16))),
              "latin1",
            );
      return new TextDecoder(charset.toLowerCase(), { fatal: false }).decode(bytes);
    } catch {
      return match;
    }
  });
}

/** Encode une valeur d'en-tête non ASCII (mots encodés UTF-8 en base64, 75 caractères au plus chacun). */
export function encodeHeaderValue(value: string): string {
  if (/^[\x20-\x7e]*$/.test(value)) return value;
  const words: string[] = [];
  let chunk = "";
  for (const char of value) {
    const candidate = chunk + char;
    // 12 caractères d'enveloppe (=?UTF-8?B?…?=) ; base64 = 4/3 de la taille en octets.
    if (Math.ceil(Buffer.byteLength(candidate, "utf8") / 3) * 4 + 12 > 75) {
      words.push(chunk);
      chunk = char;
    } else {
      chunk = candidate;
    }
  }
  if (chunk) words.push(chunk);
  return words.map((w) => `=?UTF-8?B?${Buffer.from(w, "utf8").toString("base64")}?=`).join(" ");
}

const EMAIL = /^[^\s@<>()",;:]+@[^\s@<>()",;:]+$/;

/** Lit une liste d'adresses. Les adresses invalides et les groupes vides (« undisclosed-recipients:; ») sont ignorés. */
export function parseAddressList(header: string | null | undefined): MailAddress[] {
  if (!header) return [];
  const decoded = decodeEncodedWords(header);
  const parts: string[] = [];
  let current = "";
  let quoted = false;
  let angle = 0;
  for (let i = 0; i < decoded.length; i++) {
    const char = decoded[i]!;
    if (char === "\\" && quoted) {
      current += char + (decoded[i + 1] ?? "");
      i++;
      continue;
    }
    if (char === '"') quoted = !quoted;
    else if (!quoted && char === "<") angle++;
    else if (!quoted && char === ">") angle = Math.max(0, angle - 1);
    if (!quoted && angle === 0 && (char === "," || char === ";")) {
      parts.push(current);
      current = "";
      continue;
    }
    current += char;
  }
  parts.push(current);
  const result: MailAddress[] = [];
  for (const raw of parts) {
    // « Groupe: a@b, c@d; » : on garde les adresses, pas le nom du groupe.
    const part = raw.replace(/^[^"<]*:\s*/, (m) => (m.includes("@") ? m : "")).trim();
    if (!part) continue;
    const angled = /^(.*)<([^<>]+)>\s*$/.exec(part);
    const address = (angled ? angled[2]! : part).trim().replace(/^mailto:/i, "");
    if (!EMAIL.test(address)) continue;
    const name = angled ? unquote(angled[1]!.trim()) : null;
    result.push({ name: name || null, address: address.toLowerCase() });
  }
  return result;
}

function unquote(value: string): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('"') && trimmed.endsWith('"') && trimmed.length >= 2) return trimmed.slice(1, -1).replace(/\\(.)/g, "$1");
  return trimmed;
}

/** Adresse prête pour un en-tête d'envoi : nom encodé si besoin, entre guillemets s'il contient des signes spéciaux. */
export function formatAddressHeader(address: MailAddress): string {
  if (!address.name) return address.address;
  const name = /^[\x20-\x7e]*$/.test(address.name)
    ? /[",;:<>@()[\]\\.]/.test(address.name)
      ? `"${address.name.replace(/(["\\])/g, "\\$1")}"`
      : address.name
    : encodeHeaderValue(address.name);
  return `${name} <${address.address}>`;
}

/** Affichage lisible : « Paul Dupont <paul@example.test> ». */
export function formatAddress(address: MailAddress): string {
  return address.name ? `${address.name} <${address.address}>` : address.address;
}

/** Domaine d'une adresse (« example.test »), en minuscules. */
export function domainOf(address: string): string {
  return address.slice(address.lastIndexOf("@") + 1).toLowerCase();
}
