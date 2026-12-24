import type { IdentityPlatform } from "./catalog";

/**
 * Les 13 profils d'une fiche (V7, C4, étape 14A), sans base. Ouvrir un profil et écrire à la personne sont deux choses :
 * ici, seulement l'adresse publique du profil, et seulement quand la plateforme en a une.
 */
type Platform = { label: string; hint: string; hosts: string[]; build?: (handle: string) => string | null };
const name = (pattern: RegExp, base: string) => (v: string) => (pattern.test(v) ? base + encodeURIComponent(v) : null);

export const PLATFORM_INFO: Record<IdentityPlatform, Platform> = {
  linkedin: { label: "LinkedIn", hint: "adresse du profil", hosts: ["linkedin.com"] },
  instagram: {
    label: "Instagram",
    hint: "nom d'utilisateur",
    hosts: ["instagram.com"],
    build: name(/^[\w.]{1,30}$/, "https://www.instagram.com/"),
  },
  facebook: {
    label: "Facebook",
    hint: "adresse ou nom du profil",
    hosts: ["facebook.com", "fb.com"],
    build: name(/^[\w.]{3,60}$/, "https://www.facebook.com/"),
  },
  whatsapp: {
    label: "WhatsApp",
    hint: "numéro avec l'indicatif, +32…",
    hosts: ["wa.me"],
    build: (v) => {
      const digits = v.replace(/[\s().-]/g, "");
      return /^\+\d{8,15}$/.test(digits) ? `https://wa.me/${digits.slice(1)}` : null;
    },
  },
  messenger: {
    label: "Messenger",
    hint: "nom du profil",
    hosts: ["m.me", "messenger.com"],
    build: name(/^[\w.]{3,60}$/, "https://m.me/"),
  },
  slack: { label: "Slack", hint: "adresse du profil ou identifiant", hosts: ["slack.com"] },
  teams: { label: "Microsoft Teams", hint: "adresse mail du compte ou lien", hosts: ["teams.microsoft.com", "teams.live.com"] },
  x: { label: "X", hint: "nom d'utilisateur", hosts: ["x.com", "twitter.com"], build: name(/^\w{1,15}$/, "https://x.com/") },
  tiktok: { label: "TikTok", hint: "nom d'utilisateur", hosts: ["tiktok.com"], build: name(/^[\w.]{2,24}$/, "https://www.tiktok.com/@") },
  snapchat: {
    label: "Snapchat",
    hint: "nom d'utilisateur",
    hosts: ["snapchat.com"],
    build: name(/^[\w.-]{3,15}$/, "https://www.snapchat.com/add/"),
  },
  discord: {
    label: "Discord",
    hint: "nom d'utilisateur",
    hosts: ["discord.com", "discord.gg"],
    build: name(/^\d{17,20}$/, "https://discord.com/users/"),
  },
  telegram: {
    label: "Telegram",
    hint: "nom d'utilisateur",
    hosts: ["t.me", "telegram.me"],
    build: name(/^[a-z]\w{4,31}$/i, "https://t.me/"),
  },
  strava: {
    label: "Strava",
    hint: "adresse du profil",
    hosts: ["strava.com"],
    build: name(/^\d{1,12}$/, "https://www.strava.com/athletes/"),
  },
};

const looksLikeUrl = (value: string) => /^[a-z][a-z0-9+.-]*:/i.test(value) || /^(www\.)?[a-z0-9-]+(\.[a-z0-9-]+)+\//i.test(value);

/** L'adresse à ouvrir pour cette identité, ou null : une valeur sans profil public s'affiche telle quelle, sans lien. */
export function profileUrl(platform: IdentityPlatform, value: string): string | null {
  const info = PLATFORM_INFO[platform];
  const text = value.trim();
  if (looksLikeUrl(text)) {
    let url: URL;
    try {
      url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`);
    } catch {
      return null;
    }
    const host = url.hostname.toLowerCase();
    if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
    if (!info.hosts.some((h) => host === h || host.endsWith(`.${h}`))) return null;
    url.protocol = "https:";
    return url.href;
  }
  return info.build?.(text.replace(/^@/, "")) ?? null;
}

/** Une adresse collée doit être celle de la plateforme choisie ; un pseudonyme est toujours accepté. */
export const isForeignProfile = (platform: IdentityPlatform, value: string) => looksLikeUrl(value.trim()) && !profileUrl(platform, value);
