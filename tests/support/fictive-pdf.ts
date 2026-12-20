/**
 * PDF fictifs pour les tests (plan unique 37) : des pages de texte en
 * Helvetica (WinAnsi, accents et « € » compris), ou une page « scannée »
 * faite d'une seule image, sans aucune couche texte. Aucune dépendance :
 * le fichier est écrit à la main, table des renvois comprise.
 */
const WIN_ANSI: Record<string, number> = { "€": 0x80, "’": 0x92, "‘": 0x91, "“": 0x93, "”": 0x94, "–": 0x96, "—": 0x97, œ: 0x9c, Œ: 0x8c };

function encode(text: string): string {
  let out = "";
  for (const char of text) {
    const code = WIN_ANSI[char] ?? char.charCodeAt(0);
    if (code > 0xff) throw new Error(`caractère hors WinAnsi : ${char}`);
    const c = String.fromCharCode(code);
    out += c === "(" || c === ")" || c === "\\" ? `\\${c}` : c;
  }
  return out;
}

function build(objects: string[]): Buffer {
  let body = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
  const offsets: number[] = [];
  objects.forEach((object, index) => {
    offsets.push(Buffer.byteLength(body, "latin1"));
    body += `${index + 1} 0 obj\n${object}\nendobj\n`;
  });
  const xref = Buffer.byteLength(body, "latin1");
  body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) body += `${String(offset).padStart(10, "0")} 00000 n \n`;
  body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(body, "latin1");
}

/** Un PDF dont chaque page est une liste de lignes de texte. */
export function textPdf(pages: string[][]): Buffer {
  // 1 catalogue, 2 pages, 3 police, puis pour chaque page : la page et son contenu.
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "",
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>",
  ];
  const kids: string[] = [];
  for (const lines of pages) {
    const pageId = objects.length + 1;
    const contentId = pageId + 1;
    kids.push(`${pageId} 0 R`);
    const stream = `BT /F1 11 Tf 56 790 Td 15 TL\n${lines.map((l) => `(${encode(l)}) Tj T*`).join("\n")}\nET`;
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ${contentId} 0 R /Resources << /Font << /F1 3 0 R >> >> >>`,
    );
    objects.push(`<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
  }
  objects[1] = `<< /Type /Pages /Kids [${kids.join(" ")}] /Count ${pages.length} >>`;
  return build(objects);
}

/** Un « scan » : une page faite d'une image grise, sans texte. */
export function scannedPdf(): Buffer {
  const pixels = "\x80".repeat(16);
  const content = "q 480 0 0 700 56 70 cm /Im1 Do Q";
  return build([
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /XObject << /Im1 5 0 R >> >> >>",
    `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
    `<< /Type /XObject /Subtype /Image /Width 4 /Height 4 /ColorSpace /DeviceGray /BitsPerComponent 8 /Length ${pixels.length} >>\nstream\n${pixels}\nendstream`,
  ]);
}

/** Contrat de mutuelle fictif (trois pages), son avenant et un scan : les mêmes partout dans les tests. */
export const FICTIVE_CONTRACT: string[][] = [
  [
    "Mutualité Exemple — Assurance complémentaire Hospitalisation",
    "Conditions particulières (document fictif, example.test)",
    "Organisme : Mutualité Exemple",
    "Numéro de contrat : HX-2027-0042",
    "Date d'effet : 01/01/2027",
    "Date de fin : 31/12/2027",
    "Assuré : Personne Fictive",
  ],
  [
    "Garanties",
    "- Hospitalisation en chambre commune : 100 % des frais, plafond 2 500 € par an",
    "- Frais pré- et post-hospitaliers : 80 %, 30 jours avant et 90 jours après",
    "- Ambulance : 250 € par transport",
    "Exclusions",
    "- Chirurgie esthétique sans indication médicale",
    "- Séjours en maison de repos",
  ],
  [
    "Justificatifs à fournir",
    "- Facture originale de l'hôpital",
    "- Attestation de soins",
    "Procédure",
    "Envoyer la demande de remboursement par courrier ou depuis l'espace membre.",
    "Délais",
    "- Déclarer l'hospitalisation dans les 30 jours",
    "- Stage d'attente de 6 mois pour les maladies préexistantes",
  ],
];

export const FICTIVE_AMENDMENT: string[][] = [
  [
    "Avenant n° 1 au contrat HX-2027-0042 (document fictif)",
    "Organisme : Mutualité Exemple",
    "Numéro de contrat : HX-2027-0042",
    "Date d'effet : 01/07/2027",
    "Garanties",
    "- Hospitalisation en chambre commune : 100 % des frais, plafond 4 000 € par an",
  ],
];

/** Plan unique 38 : contrat de travail fictif qui mentionne une assurance groupe et renvoie à son annexe. */
export const FICTIVE_EMPLOYMENT: string[][] = [
  [
    "Contrat de travail d'employé à durée indéterminée (document fictif)",
    "Entre Exemple SA (example.test), l'employeur, et Personne Fictive, le travailleur.",
    "Article 4 — Rémunération : 3 200 € bruts par mois.",
  ],
  [
    "Article 9 — Avantages",
    "Le travailleur bénéficie de l'assurance hospitalisation collective de l'employeur,",
    "selon le règlement repris en annexe 3.",
    "Article 10 — Préavis : selon la loi.",
  ],
];

/** Plan unique 38 : l'annexe 3, qui décrit vraiment les garanties (lue comme au plan 37). */
export const FICTIVE_ANNEX: string[][] = [
  [
    "Annexe 3 — Règlement de l'assurance hospitalisation collective (document fictif)",
    "Organisme : Assurance Fictive SA",
    "Numéro de contrat : COL-2027-0007",
    "Date d'effet : 01/03/2027",
    "Garanties",
    "- Hospitalisation : frais réels, plafond 5 000 € par an",
    "- Soins ambulatoires liés : 80 %",
    "Justificatifs à fournir",
    "- Facture d'hospitalisation",
    "- Formulaire de déclaration signé",
    "Délais",
    "- Déclarer le sinistre dans les 30 jours",
    "- Envoyer les pièces au plus tard 2 mois après la sortie",
  ],
];
