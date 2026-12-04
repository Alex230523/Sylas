import { lookup as dnsLookup, type LookupAddress } from "node:dns";
import http from "node:http";
import https from "node:https";
import { isIP } from "node:net";
import { sniffImage, type ImageType } from "../domains/inventory/format";

/**
 * Aperçu d'un lien partagé (lot 11, ADR 0038) : le NAS ouvre la page pour en
 * lire le titre, la description et l'image (balises Open Graph), comme une
 * messagerie le fait. Seule l'adresse part vers ce site ; rien de SYLAS.
 *
 * Le lien vient d'Alex mais ce qui s'y trouve ne vient pas de lui. D'où :
 * - aucune adresse privée, locale ou réservée n'est jamais contactée (le
 *   contrôle se fait sur l'adresse IP réellement résolue, à chaque
 *   connexion, redirections comprises) : un lien ne peut pas faire parler le
 *   NAS à Home Assistant ou à la box ;
 * - ports 80 et 443 seulement, trois redirections au plus, 5 secondes, 1 Mo
 *   de page et 500 Ko d'image au plus ;
 * - l'image est gardée seulement si ses octets sont un JPEG, un PNG ou un
 *   WebP (jamais un SVG) ;
 * - le texte lu n'est qu'une donnée : il part chez Claude entre balises, qui
 *   n'a aucun outil (src/ai/prompts/homestead-find.ts).
 * `SYLAS_LINK_PREVIEW=off` coupe tout.
 */
export type LinkPreview = {
  title: string | null;
  description: string | null;
  image: { bytes: Buffer; type: ImageType } | null;
};

export class LinkPreviewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LinkPreviewError";
  }
}

export const MAX_PAGE_BYTES = 1_000_000;
export const MAX_IMAGE_BYTES = 500_000;
const MAX_REDIRECTS = 3;
const USER_AGENT = "Mozilla/5.0 (compatible; SYLAS-apercu/1.0; usage personnel)";

// ── Adresses interdites (fonction pure) ──────────────────────────────────

function ipv4Parts(ip: string): number[] | null {
  const parts = ip.split(".").map(Number);
  return parts.length === 4 && parts.every((p) => Number.isInteger(p) && p >= 0 && p <= 255) ? parts : null;
}

/** Vrai pour une adresse joignable sur Internet ; faux pour tout ce qui est privé, local ou réservé. */
export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) {
    const [a = 0, b = 0] = ipv4Parts(ip)!;
    if (a === 0 || a === 10 || a === 127 || a >= 224) return false; // « ce réseau », privé, boucle, multidiffusion et réservé
    if (a === 100 && b >= 64 && b <= 127) return false; // 100.64/10 : CGNAT, et Tailscale
    if (a === 169 && b === 254) return false; // lien local (dont les métadonnées des clouds)
    if (a === 172 && b >= 16 && b <= 31) return false;
    if (a === 192 && (b === 168 || b === 0)) return false; // privé, 192.0.0/24 et 192.0.2/24
    if (a === 198 && (b === 18 || b === 19 || b === 51)) return false; // bancs d'essai et documentation
    if (a === 203 && b === 0) return false;
    return true;
  }
  if (family === 6) {
    const v = ip.toLowerCase();
    if (v === "::" || v === "::1") return false;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    if (mapped) return isPublicAddress(mapped[1]!);
    if (/^(fc|fd)/.test(v)) return false; // adresses locales uniques
    if (/^fe[89ab]/.test(v)) return false; // lien local
    if (/^ff/.test(v)) return false; // multidiffusion
    if (/^2001:0?db8:/.test(v)) return false; // documentation
    if (/^64:ff9b:/.test(v) || /^::ffff:0:/.test(v) || /^0:/.test(v)) return false;
    // Adresses qui embarquent une IPv4 (compatibles, 6to4, Teredo) : refusées plutôt que décodées.
    if (/^::(?!ffff:)/.test(v) || /^2002:/.test(v) || /^2001:0{0,4}:/.test(v)) return false;
    return true;
  }
  return false;
}

// ── Lecture des balises (fonction pure) ──────────────────────────────────

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " " };

function decode(value: string): string {
  return value
    .replace(/&#x([0-9a-f]+);/gi, (_, hex: string) => String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff)))
    .replace(/&#(\d+);/g, (_, dec: string) => String.fromCodePoint(Math.min(Number(dec), 0x10ffff)))
    .replace(/&([a-z]+);/gi, (all, name: string) => ENTITIES[name.toLowerCase()] ?? all)
    .replace(/\s+/g, " ")
    .trim();
}

function attr(tag: string, name: string): string | null {
  const match = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, "i").exec(tag);
  return match ? (match[2] ?? match[3] ?? match[4] ?? null) : null;
}

/** Titre, description et image d'une page HTML (Open Graph, puis Twitter, puis <title> et la description). */
export function parsePreview(html: string, pageUrl: string): { title: string | null; description: string | null; image: string | null } {
  const head = html.slice(0, 300_000);
  const metas = new Map<string, string>();
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const key = (attr(tag, "property") ?? attr(tag, "name"))?.toLowerCase();
    const content = attr(tag, "content");
    if (key && content && !metas.has(key)) metas.set(key, decode(content));
  }
  const titleTag = /<title[^>]*>([\s\S]{0,1000}?)<\/title>/i.exec(head)?.[1];
  const title = metas.get("og:title") ?? metas.get("twitter:title") ?? (titleTag ? decode(titleTag) : null);
  const description = metas.get("og:description") ?? metas.get("twitter:description") ?? metas.get("description") ?? null;
  const rawImage = metas.get("og:image") ?? metas.get("og:image:url") ?? metas.get("twitter:image") ?? null;
  let image: string | null = null;
  if (rawImage) {
    try {
      const resolved = new URL(rawImage, pageUrl);
      if (resolved.protocol === "https:" || resolved.protocol === "http:") image = resolved.href;
    } catch {
      image = null;
    }
  }
  return {
    title: title ? title.slice(0, 300) || null : null,
    description: description ? description.slice(0, 1000) || null : null,
    image,
  };
}

// ── Réseau ───────────────────────────────────────────────────────────────

type Response = { status: number; headers: http.IncomingHttpHeaders; body: Buffer };
export type Transport = (url: URL, options: { maxBytes: number; timeoutMs: number }) => Promise<Response>;
export type Resolver = (host: string) => Promise<string[]>;

const defaultResolver: Resolver = (host) =>
  new Promise((resolve, reject) =>
    dnsLookup(host, { all: true }, (error, addresses: LookupAddress[]) =>
      error ? reject(error) : resolve(addresses.map((a) => a.address)),
    ),
  );

/**
 * Transport par défaut : la résolution DNS est faite par `lookup`, qui refuse
 * toute adresse non publique AU MOMENT DE LA CONNEXION (pas de fenêtre où un
 * nom changerait d'adresse entre le contrôle et l'appel).
 */
function nodeTransport(resolver: Resolver): Transport {
  return (url, { maxBytes, timeoutMs }) =>
    new Promise((resolve, reject) => {
      const client = url.protocol === "https:" ? https : http;
      const request = client.request(
        url,
        {
          method: "GET",
          headers: { "user-agent": USER_AGENT, accept: "text/html,image/*;q=0.9,*/*;q=0.1", "accept-language": "fr-BE,fr;q=0.9,en;q=0.5" },
          timeout: timeoutMs,
          // Node appelle `lookup` en mode « toutes les adresses » (choix automatique IPv4/IPv6) ou « une seule ».
          lookup: ((host: string, lookupOptions: { all?: boolean }, callback: (...args: unknown[]) => void) => {
            resolver(host).then(
              (addresses) => {
                // Un nom qui pointe, même en partie, vers une adresse privée est refusé en entier.
                if (!addresses.length || !addresses.every(isPublicAddress)) {
                  callback(new LinkPreviewError("adresse privée ou réservée refusée"));
                  return;
                }
                if (lookupOptions?.all)
                  callback(
                    null,
                    addresses.map((address) => ({ address, family: isIP(address) })),
                  );
                else callback(null, addresses[0]!, isIP(addresses[0]!));
              },
              (error: Error) => callback(error),
            );
          }) as unknown as http.RequestOptions["lookup"],
        },
        (response) => {
          const chunks: Buffer[] = [];
          let size = 0;
          response.on("data", (chunk: Buffer) => {
            size += chunk.length;
            if (size > maxBytes) {
              request.destroy(new LinkPreviewError("réponse trop grande"));
              return;
            }
            chunks.push(chunk);
          });
          response.on("end", () => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: Buffer.concat(chunks) }));
          response.on("error", reject);
        },
      );
      request.on("timeout", () => request.destroy(new LinkPreviewError("délai dépassé")));
      request.on("error", reject);
      request.end();
    });
}

function checkUrl(url: URL): void {
  if (url.protocol !== "https:" && url.protocol !== "http:") throw new LinkPreviewError("seuls http et https sont lus");
  if (url.username || url.password) throw new LinkPreviewError("lien avec identifiants refusé");
  if (url.port && url.port !== "80" && url.port !== "443") throw new LinkPreviewError("port refusé");
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (isIP(host) && !isPublicAddress(host)) throw new LinkPreviewError("adresse privée ou réservée refusée");
  if (/(^|\.)(localhost|local|internal|lan|home|ts\.net)$/i.test(host)) throw new LinkPreviewError("nom local refusé");
}

export function createLinkPreview(options: { transport?: Transport; resolver?: Resolver; timeoutMs?: number } = {}) {
  const transport = options.transport ?? nodeTransport(options.resolver ?? defaultResolver);
  const timeoutMs = options.timeoutMs ?? 5000;

  async function get(start: string, maxBytes: number): Promise<{ response: Response; url: URL }> {
    let url = new URL(start);
    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      checkUrl(url);
      const response = await transport(url, { maxBytes, timeoutMs });
      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.location;
        if (!location || hop === MAX_REDIRECTS) throw new LinkPreviewError("trop de redirections");
        url = new URL(location, url);
        continue;
      }
      if (response.status < 200 || response.status >= 300) throw new LinkPreviewError(`HTTP ${response.status}`);
      return { response, url };
    }
    throw new LinkPreviewError("trop de redirections");
  }

  return {
    async preview(link: string): Promise<LinkPreview> {
      const { response, url } = await get(link, MAX_PAGE_BYTES);
      const type = String(response.headers["content-type"] ?? "").toLowerCase();
      // Un lien direct vers une image : c'est l'image, sans titre.
      if (type.startsWith("image/")) {
        const kind = sniffImage(response.body);
        return {
          title: null,
          description: null,
          image: kind && response.body.length <= MAX_IMAGE_BYTES ? { bytes: response.body, type: kind } : null,
        };
      }
      if (!type.includes("html")) return { title: null, description: null, image: null };
      const meta = parsePreview(response.body.toString("utf8"), url.href);
      let image: LinkPreview["image"] = null;
      if (meta.image) {
        try {
          const picture = await get(meta.image, MAX_IMAGE_BYTES);
          const kind = sniffImage(picture.response.body);
          if (kind) image = { bytes: picture.response.body, type: kind };
        } catch {
          // Une image trop grande ou introuvable n'empêche pas le titre.
          image = null;
        }
      }
      return { title: meta.title, description: meta.description, image };
    },
  };
}

export type LinkPreviewer = ReturnType<typeof createLinkPreview>;

/** `null` quand l'aperçu est coupé (`SYLAS_LINK_PREVIEW=off`). */
export function linkPreviewFromEnv(env: Record<string, string | undefined> = process.env): LinkPreviewer | null {
  return env.SYLAS_LINK_PREVIEW === "off" ? null : createLinkPreview();
}
