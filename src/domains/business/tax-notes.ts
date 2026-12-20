/**
 * Plan unique 34 : repères fiscaux belges pour ce qu'une société verse à Alex (Prêt). Chaque valeur est
 * DATÉE (année de revenus, période d'application, jour du relevé) et SOURCÉE (au moins une source, dont
 * la nature est dite). Elle n'entre dans un calcul qu'une fois VALIDÉE par Alex pour cette année et
 * cette valeur exacte (`tax_parameter_validations`) : avant, l'écran la montre comme un repère à
 * valider. Un régime qui dépend d'une condition qu'SYLAS ne connaît pas (attestation, conditions des
 * parts) porte `uncertain`, et l'écran le signale.
 *
 * Aucune valeur n'est tirée d'une maquette. Ce sont des repères à vérifier avec un comptable, pas un
 * conseil fiscal. Relevé du 20 décembre 2026.
 */

export const TAX_NOTES_CHECKED_ON = "2026-12-20";

export type TaxSource = { title: string; url: string; official: boolean };

const SRC = {
  securex: {
    title: "Securex, Fiscoliste de janvier 2026 (montants EI 2026 et EI 2027)",
    url: "https://www.securex.be/getattachment/00e248e1-27eb-4cab-92ef-31d680e98826/Fiscoliste-janvier-2026.pdf",
    official: false,
  },
  accountable: {
    title: "Accountable, les droits d'auteur en Belgique (plafonds 2025 et 2026)",
    url: "https://www.accountable.eu/fr-be/help-center/tout-ce-que-vous-devez-savoir-sur-les-droits-dauteur-en-belgique/",
    official: false,
  },
  bakerTilly: {
    title: "Baker Tilly, le retour des droits d'auteur dans le secteur informatique",
    url: "https://bakertilly.be/fr/news/les-droits-dauteur-dans-le-secteur-informatique-ils-font-leur-grand-retour/",
    official: false,
  },
  itaa: {
    title: "ITAA, secteur IT : le retour des droits d'auteur",
    url: "https://www.blogitaa.be/fr/2026/09/21/secteur-it-le-retour-des-droits-dauteur/",
    official: false,
  },
  degand: {
    title: "Degand & Partners, droits d'auteur rouverts aux développeurs, sans le même forfait de frais",
    url: "https://blog.degandpartners.com/fr/article/droits-dauteur-et-remuneration-le-regime-est-rouvert-aux-developpeurs-mais-sans-le-meme-forfait-de-frais/32623",
    official: false,
  },
  finDividends: {
    title: "SPF Finances, exonération des dividendes",
    url: "https://fin.belgium.be/fr/particuliers/avantages-fiscaux/exoneration-dividendes",
    official: true,
  },
  belfius: {
    title: "Belfius, l'exonération du précompte mobilier de A à Z",
    url: "https://www.belfius.be/retail/fr/moments-cles/impots/fiscalite-quotidien/investissements/infos-generales/dividende/index.aspx",
    official: false,
  },
  taxwin: {
    title: "TaxWin, précompte sur les dividendes VVPR-bis (loi-programme du 30 mai 2026)",
    url: "https://www.taxwin.be/fr/tw_actu_b/document/news20260605-1-fr",
    official: false,
  },
  mbaFisca: {
    title: "MBA Fisca, dividendes VVPR-bis : 15 % puis 18 %",
    url: "https://www.mba-fisca.be/actualites/9653/dividendes-vvpr-bis-plus-que-quelques-semaines-pour-profiter-du-taux-de-15/",
    official: false,
  },
  partners: {
    title: "Partners Group, VVPRbis ou réserve de liquidation",
    url: "https://partnersgroup.be/blog/vvprbis-reserve-liquidation-belgique",
    official: false,
  },
  tetralaw: {
    title: "Tetralaw, loi-programme et réforme : VVPRbis et réserve de liquidation",
    url: "https://www.tetralaw.com/actualites/categories/droit-social-16324/articles/loi-programme-reforme-pensions-larizona-passe-laction-427.htm",
    official: false,
  },
} satisfies Record<string, TaxSource>;

export const TAX_PARAM_KEYS = [
  "royalties.cap",
  "royalties.withholding",
  "royalties.relative_share",
  "dividend.withholding",
  "dividend.exemption",
  "dividend.vvprbis",
] as const;
export type TaxParamKey = (typeof TAX_PARAM_KEYS)[number];

export type TaxParam = {
  key: TaxParamKey;
  /** Année des revenus (l'exercice d'imposition est l'année suivante). */
  incomeYear: number;
  value: number;
  unit: "eur" | "rate";
  label: string;
  /** Période d'application dans l'année, quand la valeur change en cours d'année (AAAA-MM-JJ, bornes comprises). */
  from?: string;
  to?: string;
  sources: readonly TaxSource[];
  checkedOn: string;
  /** Ce qu'SYLAS ne sait pas et qui décide si la valeur s'applique : l'écran le signale. */
  uncertain?: string;
};

const checkedOn = TAX_NOTES_CHECKED_ON;

export const TAX_PARAMS: readonly TaxParam[] = [
  {
    key: "royalties.cap",
    incomeYear: 2025,
    value: 75_360,
    unit: "eur",
    label: "Plafond annuel des droits d'auteur (revenus mobiliers)",
    sources: [SRC.securex, SRC.accountable],
    checkedOn,
  },
  {
    key: "royalties.cap",
    incomeYear: 2026,
    value: 77_220,
    unit: "eur",
    label: "Plafond annuel des droits d'auteur (revenus mobiliers)",
    sources: [SRC.securex, SRC.accountable, SRC.bakerTilly],
    checkedOn,
  },
  {
    key: "royalties.withholding",
    incomeYear: 2026,
    value: 0.15,
    unit: "rate",
    label: "Précompte mobilier sur les droits d'auteur",
    sources: [SRC.itaa, SRC.degand],
    checkedOn,
    uncertain:
      "Sans attestation du travail des arts, plus de forfait de frais depuis le 1er janvier 2026 : le précompte porte sur le brut. À confirmer selon ta situation.",
  },
  {
    key: "royalties.relative_share",
    incomeYear: 2026,
    value: 0.3,
    unit: "rate",
    label: "Part maximale des droits d'auteur dans la rémunération",
    sources: [SRC.accountable, SRC.itaa],
    checkedOn,
    uncertain: "La part se calcule sur l'ensemble de ta rémunération pour ce travail, que SYLAS ne connaît pas.",
  },
  {
    key: "dividend.withholding",
    incomeYear: 2026,
    value: 0.3,
    unit: "rate",
    label: "Précompte mobilier ordinaire sur un dividende",
    sources: [SRC.belfius, SRC.finDividends],
    checkedOn,
  },
  {
    key: "dividend.exemption",
    incomeYear: 2025,
    value: 833,
    unit: "eur",
    label: "Dividendes exonérés à la déclaration (première tranche)",
    sources: [SRC.finDividends],
    checkedOn,
  },
  {
    key: "dividend.exemption",
    incomeYear: 2026,
    value: 833,
    unit: "eur",
    label: "Dividendes exonérés à la déclaration (première tranche)",
    sources: [SRC.finDividends],
    checkedOn,
  },
  {
    key: "dividend.vvprbis",
    incomeYear: 2026,
    value: 0.15,
    unit: "rate",
    label: "Précompte VVPR-bis (dividende attribué jusqu'au 30 juin 2026)",
    from: "2026-01-01",
    to: "2026-06-30",
    sources: [SRC.taxwin, SRC.mbaFisca],
    checkedOn,
    uncertain: "Seulement si tes parts y ont droit (apport en numéraire, petite société, actions nominatives, délai d'attente).",
  },
  {
    key: "dividend.vvprbis",
    incomeYear: 2026,
    value: 0.18,
    unit: "rate",
    label: "Précompte VVPR-bis (dividende attribué depuis le 1er juillet 2026)",
    from: "2026-07-01",
    to: "2026-12-31",
    sources: [SRC.taxwin, SRC.mbaFisca],
    checkedOn,
    uncertain: "Seulement si tes parts y ont droit (apport en numéraire, petite société, actions nominatives, délai d'attente).",
  },
];

/** Identifiant stable d'une valeur : clé, année et, si la valeur change en cours d'année, son début. */
export const paramId = (p: Pick<TaxParam, "key" | "incomeYear" | "from">) => `${p.key}:${p.incomeYear}${p.from ? `:${p.from}` : ""}`;

/** Les valeurs d'un repère pour une année de revenus (plusieurs s'il change en cours d'année). */
export function paramsOf(key: TaxParamKey, incomeYear: number): TaxParam[] {
  return TAX_PARAMS.filter((p) => p.key === key && p.incomeYear === incomeYear);
}

/** La valeur qui s'applique tel jour, ou null si aucune n'a été relevée. */
export function paramOn(key: TaxParamKey, day: string): TaxParam | null {
  const year = Number(day.slice(0, 4));
  return paramsOf(key, year).find((p) => (!p.from || day >= p.from) && (!p.to || day <= p.to)) ?? null;
}

export type TaxValidation = { key: string; incomeYear: number; value: number; validatedOn: string };

/**
 * Une valeur est validée si Alex l'a validée pour cette année ET cette valeur exacte. La validation
 * d'un repère qui change en cours d'année est stockée sous `clé.from_AAAAMMJJ` (voir `validationKey`).
 */
export const validationKey = (p: Pick<TaxParam, "key" | "from">) => (p.from ? `${p.key}.from_${p.from.replaceAll("-", "")}` : p.key);

export function validationOf(p: TaxParam, validations: readonly TaxValidation[]): TaxValidation | null {
  return validations.find((v) => v.key === validationKey(p) && v.incomeYear === p.incomeYear && v.value === p.value) ?? null;
}

/** Repères qui ne sont pas des valeurs (pas de calcul) : dits tels quels, avec leurs sources. */
export const TAX_NOTES: readonly { title: string; text: string; sources: readonly TaxSource[]; uncertain?: boolean }[] = [
  {
    title: "Réserve de liquidation",
    text: "10 % à la constitution, puis, pour les réserves constituées depuis 2026, 9,8 % à la distribution après trois ans. Les réserves plus anciennes gardent leur taux.",
    sources: [SRC.partners, SRC.tetralaw],
    uncertain: true,
  },
  {
    title: "Ce que fait SYLAS",
    text: "Il additionne les versements de l'année : brut, précompte retenu (celui de ton relevé) et net. Il ne calcule pas l'impôt final et ne met rien de côté tout seul.",
    sources: [],
  },
];
