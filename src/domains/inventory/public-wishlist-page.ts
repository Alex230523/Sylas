import type { PublicWish } from "./public-wishlist";

/**
 * La page de la wishlist partagée, écrite à la main : un seul document HTML, style en ligne, **aucun script**, aucun
 * fichier de SYLAS à charger. C'est ce qui permet de n'ouvrir sur Internet que cette adresse (ADR 0081) : la page ne
 * demande rien d'autre au serveur. Tout texte venu de la base est échappé.
 */
const escape = (value: string) =>
  value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;").replace(/'/g, "&#39;");

const euros = (cents: number) =>
  `${(cents / 100).toLocaleString("fr-BE", { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })} €`;

const STYLE = `
:root{color-scheme:light dark;--bg:#f5f7fb;--card:#fff;--ink:#101828;--soft:#475467;--line:#d0d5dd;--accent:#1d4ed8;--on:#fff;--ok:#067647}
@media (prefers-color-scheme:dark){:root{--bg:#0d1117;--card:#161b22;--ink:#f0f3f6;--soft:#b1bac4;--line:#3d444d;--accent:#79b8ff;--on:#0d1117;--ok:#56d364}}
*{box-sizing:border-box}body{margin:0;font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif;background:var(--bg);color:var(--ink)}
main{max-width:980px;margin:0 auto;padding:24px 16px 48px}h1{font-size:1.7rem;margin:0 0 4px}h2{font-size:1.1rem;margin:28px 0 10px}
p{margin:0}.intro{color:var(--soft);margin-bottom:8px}.note{padding:10px 12px;border:1px solid var(--line);border-radius:10px;background:var(--card);margin:12px 0}
ul{list-style:none;margin:0;padding:0;display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(min(100%,290px),1fr))}
li{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px;display:grid;gap:8px;align-content:start}
.top{display:flex;justify-content:space-between;gap:12px;align-items:flex-start}.name{font-weight:600;overflow-wrap:anywhere}
a{color:var(--accent)}.price{font-weight:600;white-space:nowrap}.tags{color:var(--soft);font-size:.85rem}.notes{color:var(--soft);font-size:.9rem;white-space:pre-line;overflow-wrap:anywhere}
.taken{color:var(--ok);font-weight:600}li.is-taken .name{color:var(--soft)}
form{display:flex;flex-wrap:wrap;gap:8px;align-items:flex-end}label{display:grid;gap:2px;font-size:.85rem;color:var(--soft);flex:1 1 140px}
input{font:inherit;min-height:44px;padding:8px 10px;border:1px solid var(--line);border-radius:10px;background:var(--bg);color:var(--ink);width:100%}
button{font:inherit;font-weight:600;min-height:44px;padding:8px 16px;border:0;border-radius:999px;background:var(--accent);color:var(--on);cursor:pointer}
a:focus-visible,input:focus-visible,button:focus-visible{outline:3px solid var(--accent);outline-offset:2px}footer{margin-top:32px;color:var(--soft);font-size:.85rem}
`;

export type PublicPageNotice = "pris" | "deja" | "introuvable" | "trop" | null;

const NOTICES: Record<Exclude<PublicPageNotice, null>, string> = {
  pris: "C'est noté : les autres voient que c'est pris. Alex, lui, ne le voit pas.",
  deja: "Quelqu'un vient de prendre cette envie : choisis-en une autre.",
  introuvable: "Cette envie n'est plus dans la liste.",
  trop: "Trop d'essais d'un coup : réessaie dans quelques minutes.",
};

export function publicWishlistHtml(input: { owner: string; action: string; wishes: PublicWish[]; notice: PublicPageNotice }): string {
  const groups = new Map<string, PublicWish[]>();
  for (const wish of input.wishes) groups.set(wish.priorityLabel, [...(groups.get(wish.priorityLabel) ?? []), wish]);
  const card = (w: PublicWish) => `<li${w.taken ? ' class="is-taken"' : ""}>
<div class="top"><p class="name">${
    w.url ? `<a href="${escape(w.url)}" target="_blank" rel="noopener noreferrer">${escape(w.name)}<span> ↗</span></a>` : escape(w.name)
  }</p>${w.priceCents !== null ? `<p class="price">${escape(euros(w.priceCents))}</p>` : ""}</div>
${w.categories.length ? `<p class="tags">${w.categories.map(escape).join(" · ")}</p>` : ""}
${w.notes ? `<p class="notes">${escape(w.notes)}</p>` : ""}
${
  w.taken
    ? `<p class="taken">Déjà pris${w.takenBy ? ` par ${escape(w.takenBy)}` : ""}</p>`
    : `<form method="post" action="${escape(input.action)}"><input type="hidden" name="wishId" value="${escape(w.id)}">
<label>Ton prénom (facultatif)<input name="name" maxlength="60" autocomplete="given-name"></label>
<button type="submit" aria-label="Je le prends : ${escape(w.name)}">Je le prends</button></form>`
}
</li>`;
  return `<!doctype html>
<html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="robots" content="noindex,nofollow"><meta name="referrer" content="no-referrer">
<title>La wishlist de ${escape(input.owner)}</title><style>${STYLE}</style></head>
<body><main>
<h1>La wishlist de ${escape(input.owner)}</h1>
<p class="intro">Des idées de cadeaux. Quand tu en prends une, coche-la : les autres le verront, ${escape(input.owner)} non.</p>
${input.notice ? `<p class="note" role="status">${escape(NOTICES[input.notice])}</p>` : ""}
${
  input.wishes.length === 0
    ? `<p class="note">Rien dans la liste pour l'instant.</p>`
    : [...groups].map(([label, wishes]) => `<h2>${escape(label)}</h2>\n<ul>${wishes.map(card).join("\n")}</ul>`).join("\n")
}
<footer><p>Ce lien est personnel : ne le transmets qu'aux personnes concernées. Une envie cochée par erreur ? Préviens ${escape(input.owner)}, qui peut tout remettre à zéro sans voir ce qui était coché.</p></footer>
</main></body></html>`;
}
