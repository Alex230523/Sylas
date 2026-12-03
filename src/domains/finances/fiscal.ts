/**
 * Rappels fiscaux belges (règle « Rappels fiscaux », lot 4) : trois tâches par
 * an, dans le contexte Perso. Fichier pur, testé dans tests/unit/finances.test.ts.
 *
 * Les dates limites et les plafonds changent chaque année. Ceux qui sont
 * connus sont écrits ici avec leur source et le jour où ils ont été vérifiés ;
 * pour une année absente, la tâche dit de vérifier dans MyMinfin plutôt que
 * d'affirmer une date. À compléter chaque année (docs/lots/LOT-04.md).
 *
 * Ce ne sont pas des conseils fiscaux : seulement des rappels de calendrier.
 */
export type FiscalReminder = {
  kind: "attestations" | "declaration" | "epargne-pension";
  title: string;
  notes: string;
  dueOn: string;
  /** Identifiant stable : une seule tâche par rappel et par an. */
  externalId: string;
};

/**
 * Date limite de la déclaration en ligne (MyMinfin / Tax-on-web), par année
 * de déclaration. 2027 (revenus 2026) : 15 juillet 2027, Wikifin (FSMA),
 * vérifié le 3 décembre 2026.
 */
export const TAX_ON_WEB_DEADLINES: Readonly<Record<number, string>> = {
  2027: "2027-07-15",
};

/**
 * Plafonds de l'épargne-pension, par année de versement. 2026 : 1 050 €
 * (réduction de 30 %) ou 1 350 € (25 %), KBC « plafonds fiscaux », vérifié le
 * 3 décembre 2026.
 */
export const PENSION_SAVINGS_CAPS: Readonly<Record<number, string>> = {
  2026: "1 050 € (réduction de 30 %) ou 1 350 € (réduction de 25 %)",
};

/** Rappels à créer à cette date (AAAA-MM-JJ) : chacun a sa fenêtre dans l'année. */
export function fiscalRemindersDue(today: string): FiscalReminder[] {
  const year = Number(today.slice(0, 4));
  const day = today.slice(5);
  const due: FiscalReminder[] = [];

  if (day >= "03-01" && day <= "04-30") {
    due.push({
      kind: "attestations",
      title: `Rassembler les attestations fiscales de ${year - 1}`,
      notes:
        "Elles arrivent en février et en mars : épargne-pension, prêt hypothécaire, titres-services, dons, frais de garde. " +
        "Range-les dans Documents, elles serviront pour la déclaration.",
      dueOn: `${year}-04-15`,
      externalId: `fiscal:attestations:${year}`,
    });
  }

  const deadline = TAX_ON_WEB_DEADLINES[year];
  const declarationEnd = deadline ?? `${year}-07-15`;
  if (day >= "05-02" && today <= declarationEnd) {
    due.push({
      kind: "declaration",
      title: `Déclaration d'impôt ${year} (revenus ${year - 1})`,
      notes: deadline
        ? `MyMinfin › Tax-on-web : vérifier la proposition ou remplir la déclaration. Date limite en ligne : ${deadline}.`
        : "MyMinfin › Tax-on-web : vérifier la proposition ou remplir la déclaration. " +
          "Vérifie la date limite de cette année dans MyMinfin (mi-juillet les années précédentes).",
      dueOn: declarationEnd,
      externalId: `fiscal:declaration:${year}`,
    });
  }

  if (day >= "12-01" && day <= "12-24") {
    const caps = PENSION_SAVINGS_CAPS[year];
    due.push({
      kind: "epargne-pension",
      title: `Épargne-pension ${year} : verser avant le 31 décembre`,
      notes: caps
        ? `Plafonds ${year} : ${caps}. Vérifie le plafond choisi auprès de ta banque.`
        : "Le plafond change chaque année : vérifie-le auprès de ta banque avant de verser.",
      dueOn: `${year}-12-20`,
      externalId: `fiscal:epargne-pension:${year}`,
    });
  }
  return due;
}
