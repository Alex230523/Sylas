import { isTextBlock, normalizeRuns, plainText, signatureRuns, type ComposeBlock, type ComposeDoc, type Run } from "./compose-doc";

/**
 * Comparer deux versions d'un brouillon (Communication V7, 11.4) : ajouts, suppressions, déplacements, texte modifié,
 * mise en forme, changements de destination des boutons, objet et signature. Les blocs se suivent par leur
 * identifiant stable. Chaque différence a une phrase lisible (pour l'écran comme pour un lecteur d'écran). Pur.
 */
export type DiffKind = "added" | "removed" | "moved" | "text" | "format" | "destination" | "subject" | "signature";
export type DiffItem = { kind: DiffKind; label: string };
export type VersionContent = { subject: string; document: ComposeDoc; signatureBody: string | null; signatureRuns: Run[] | null };

/** Une signature compte avec ses styles et ses liens : `null` et un simple texte sont pareils. */
export const signatureKey = (v: Pick<VersionContent, "signatureBody" | "signatureRuns">) =>
  JSON.stringify(normalizeRuns(signatureRuns(v.signatureBody === null ? null : { body: v.signatureBody, runs: v.signatureRuns })));

const TYPE_NAMES: Record<ComposeBlock["type"], string> = {
  paragraph: "paragraphe",
  heading: "titre",
  "list-item": "élément de liste",
  quote: "citation",
  callout: "encadré",
  divider: "séparateur",
  table: "tableau",
  button: "bouton",
  image: "image",
};

const cut = (s: string, n = 60) => {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? `${t.slice(0, n - 1)}…` : t || "(vide)";
};

/** Ce qu'un bloc dit, en quelques mots. */
export function describeBlock(b: ComposeBlock): string {
  if (isTextBlock(b)) return `${TYPE_NAMES[b.type]} « ${cut(plainText(b.runs))} »`;
  if (b.type === "button") return `bouton « ${cut(b.label, 40)} »`;
  if (b.type === "image") return `image « ${cut(b.alt || "sans texte alternatif", 40)} »`;
  if (b.type === "table") return `tableau de ${b.rows.length} × ${b.rows[0]!.length}`;
  return TYPE_NAMES[b.type];
}

/** Les identifiants communs qui gardent leur ordre (plus longue sous-suite commune) ; les autres ont bougé. */
function stableIds(a: string[], b: string[]): Set<string> {
  const dp: number[][] = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) dp[i]![j] = a[i] === b[j] ? dp[i + 1]![j + 1]! + 1 : Math.max(dp[i + 1]![j]!, dp[i]![j + 1]!);
  const keep = new Set<string>();
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      keep.add(a[i]!);
      i++;
      j++;
    } else if (dp[i + 1]![j]! >= dp[i]![j + 1]!) i++;
    else j++;
  }
  return keep;
}

const styleKey = (b: ComposeBlock) => {
  const { id: _id, ...rest } = b as ComposeBlock & { runs?: unknown };
  if (isTextBlock(b)) return JSON.stringify({ ...rest, runs: b.runs.map(({ text: _t, ...marks }) => marks), text: undefined });
  return JSON.stringify(rest);
};

export function compareVersions(before: VersionContent, after: VersionContent): DiffItem[] {
  const out: DiffItem[] = [];
  if (before.subject.trim() !== after.subject.trim())
    out.push({ kind: "subject", label: `Objet : « ${cut(before.subject)} » → « ${cut(after.subject)} »` });
  const a = new Map(before.document.blocks.map((b) => [b.id, b]));
  const b = new Map(after.document.blocks.map((x) => [x.id, x]));
  const common = after.document.blocks.filter((x) => a.has(x.id)).map((x) => x.id);
  const stable = stableIds(
    before.document.blocks.filter((x) => b.has(x.id)).map((x) => x.id),
    common,
  );
  for (const x of before.document.blocks) if (!b.has(x.id)) out.push({ kind: "removed", label: `Supprimé : ${describeBlock(x)}` });
  for (const x of after.document.blocks) {
    const old = a.get(x.id);
    if (!old) {
      out.push({ kind: "added", label: `Ajouté : ${describeBlock(x)}` });
      continue;
    }
    if (!stable.has(x.id)) out.push({ kind: "moved", label: `Déplacé : ${describeBlock(x)}` });
    if (old.type === "button" && x.type === "button") {
      if (old.href.trim() !== x.href.trim())
        out.push({
          kind: "destination",
          label: `Destination du bouton « ${cut(x.label, 40)} » : ${old.href.trim() || "(vide)"} → ${x.href.trim() || "(vide)"}`,
        });
      if (old.label.trim() !== x.label.trim())
        out.push({ kind: "text", label: `Texte du bouton : « ${cut(old.label, 40)} » → « ${cut(x.label, 40)} »` });
      const { href: _h1, label: _l1, ...oldLook } = old;
      const { href: _h2, label: _l2, ...newLook } = x;
      if (JSON.stringify(oldLook) !== JSON.stringify(newLook))
        out.push({ kind: "format", label: `Apparence modifiée : ${describeBlock(x)}` });
      continue;
    }
    if (isTextBlock(old) && isTextBlock(x)) {
      const before = plainText(old.runs);
      const now = plainText(x.runs);
      if (before !== now) out.push({ kind: "text", label: `Texte modifié : « ${cut(before)} » → « ${cut(now)} »` });
      // Mêmes mots, autre style (gras, lien, titre, alignement…) : une modification de mise en forme.
      const links = (runs: typeof x.runs) => runs.filter((r) => r.href !== undefined).map((r) => r.href!.trim());
      if (JSON.stringify(links(old.runs)) !== JSON.stringify(links(x.runs)))
        out.push({
          kind: "destination",
          label: `Liens modifiés dans ${describeBlock(x)} : ${links(old.runs).join(", ") || "aucun"} → ${links(x.runs).join(", ") || "aucun"}`,
        });
      else if (styleKey(old) !== styleKey(x)) out.push({ kind: "format", label: `Mise en forme modifiée : ${describeBlock(x)}` });
      continue;
    }
    if (JSON.stringify(old) !== JSON.stringify(x)) out.push({ kind: "format", label: `Modifié : ${describeBlock(x)}` });
  }
  if (signatureKey(before) !== signatureKey(after))
    out.push({
      kind: "signature",
      label: after.signatureBody?.trim()
        ? before.signatureBody?.trim()
          ? "Signature modifiée"
          : "Signature ajoutée"
        : "Signature retirée",
    });
  return out;
}

/** Une phrase courte pour la liste des versions : la nature de la transformation. */
export function summarizeDiff(items: DiffItem[]): string {
  if (!items.length) return "Aucun changement de texte";
  const count = (k: DiffKind) => items.filter((i) => i.kind === k).length;
  const parts = [
    count("text") && "texte modifié",
    count("added") && `${count("added")} ajout${count("added") > 1 ? "s" : ""}`,
    count("removed") && `${count("removed")} suppression${count("removed") > 1 ? "s" : ""}`,
    count("moved") && `${count("moved")} déplacement${count("moved") > 1 ? "s" : ""}`,
    count("format") && "mise en forme",
    count("destination") && "destinations",
    count("subject") && "objet",
    count("signature") && "signature",
  ].filter(Boolean) as string[];
  const text = parts.join(", ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}
