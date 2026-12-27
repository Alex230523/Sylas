/**
 * Biens immobiliers (ADR 0068) : listes de choix et calculs purs.
 *
 * Tout se calcule en centimes, à partir de ce qu'Alex a noté : les baux en
 * cours, les charges récurrentes, le prix payé. Aucun chiffre n'est inventé :
 * sans prix, pas de rendement ; sans bail, le loyer attendu est montré comme
 * une estimation, jamais comme un loyer reçu.
 */
export const PROPERTY_KINDS = {
  appartement: "Appartement",
  maison: "Maison",
  studio: "Studio",
  kot: "Kot",
  garage: "Garage ou parking",
  commerce: "Commerce ou bureau",
  terrain: "Terrain",
  autre: "Autre",
} as const;
export type PropertyKind = keyof typeof PROPERTY_KINDS;
export const PROPERTY_KIND_IDS = Object.keys(PROPERTY_KINDS) as [PropertyKind, ...PropertyKind[]];

export const PROPERTY_ROLES = { owner: "Propriétaire", tenant: "Locataire" } as const;
export type PropertyRole = keyof typeof PROPERTY_ROLES;
export const PROPERTY_ROLE_IDS = Object.keys(PROPERTY_ROLES) as [PropertyRole, ...PropertyRole[]];

export const PROPERTY_STAGES = { projet: "À l'étude", actif: "En cours", ancien: "Ancien" } as const;
export type PropertyStage = keyof typeof PROPERTY_STAGES;
export const PROPERTY_STAGE_IDS = Object.keys(PROPERTY_STAGES) as [PropertyStage, ...PropertyStage[]];

export const REGIONS = { bruxelles: "Bruxelles", wallonie: "Wallonie", flandre: "Flandre" } as const;
export type Region = keyof typeof REGIONS;
export const REGION_IDS = Object.keys(REGIONS) as [Region, ...Region[]];

export const LEASE_KINDS = {
  residence_principale: "Résidence principale",
  courte_duree: "Courte durée",
  etudiant: "Étudiant",
  colocation: "Colocation",
  commercial: "Commercial",
  garage: "Garage ou parking",
  autre: "Autre",
} as const;
export type LeaseKind = keyof typeof LEASE_KINDS;
export const LEASE_KIND_IDS = Object.keys(LEASE_KINDS) as [LeaseKind, ...LeaseKind[]];

export const CHARGES_KINDS = { provision: "Provision (décompte en fin d'année)", forfait: "Forfait" } as const;
export type ChargesKind = keyof typeof CHARGES_KINDS;
export const CHARGES_KIND_IDS = Object.keys(CHARGES_KINDS) as [ChargesKind, ...ChargesKind[]];

export const DEPOSIT_KINDS = {
  compte_bloque: "Compte bloqué",
  garantie_bancaire: "Garantie bancaire",
  cpas: "CPAS",
  autre: "Autre",
} as const;
export type DepositKind = keyof typeof DEPOSIT_KINDS;
export const DEPOSIT_KIND_IDS = Object.keys(DEPOSIT_KINDS) as [DepositKind, ...DepositKind[]];

export const CHARGE_CATEGORIES = {
  taxe: "Taxe ou précompte",
  assurance: "Assurance",
  copropriete: "Copropriété, syndic",
  entretien: "Entretien",
  energie: "Énergie",
  eau: "Eau",
  internet: "Internet, télé",
  gestion: "Gestion, agence",
  pret: "Prêt",
  loyer: "Loyer que je paie",
  autre: "Autre",
} as const;
export type ChargeCategory = keyof typeof CHARGE_CATEGORIES;
export const CHARGE_CATEGORY_IDS = Object.keys(CHARGE_CATEGORIES) as [ChargeCategory, ...ChargeCategory[]];

export const PERIODS = { mois: "par mois", trimestre: "par trimestre", an: "par an" } as const;
export type Period = keyof typeof PERIODS;
export const PERIOD_IDS = Object.keys(PERIODS) as [Period, ...Period[]];
const PER_YEAR: Record<Period, number> = { mois: 12, trimestre: 4, an: 1 };

export type LeaseDates = { startsOn: string; endsOn: string | null; endedOn: string | null };
export type LeaseState = "upcoming" | "running" | "ended";
export const LEASE_STATE_LABELS: Record<LeaseState, string> = { upcoming: "À venir", running: "En cours", ended: "Terminé" };

/**
 * Où en est un bail. Une échéance dépassée ne le termine pas : beaucoup de
 * baux se prolongent seuls. Seule la date de départ notée par Alex le clôt.
 */
export function leaseState(lease: LeaseDates, today: string): LeaseState {
  if (lease.endedOn && lease.endedOn < today) return "ended";
  if (lease.startsOn > today) return "upcoming";
  return "running";
}

/** Jours entre deux dates locales (AAAA-MM-JJ), sans heure ni fuseau. */
function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

export type ChargeLine = {
  amountCents: number;
  period: Period;
  category: ChargeCategory;
  recoverable: boolean;
  startsOn: string | null;
  endsOn: string | null;
};

export function chargeActive(charge: Pick<ChargeLine, "startsOn" | "endsOn">, today: string): boolean {
  return (!charge.startsOn || charge.startsOn <= today) && (!charge.endsOn || charge.endsOn >= today);
}

export function annualCents(charge: Pick<ChargeLine, "amountCents" | "period">): number {
  return charge.amountCents * PER_YEAR[charge.period];
}

export type LeaseLine = LeaseDates & { rentCents: number; chargesCents: number };

export type PropertyFacts = {
  role: PropertyRole;
  stage: PropertyStage;
  usedByMe: boolean;
  priceCents: number | null;
  feesCents: number | null;
  valueCents: number | null;
  expectedRentCents: number | null;
  sharePct: number;
};

export type YearFigures = {
  /** Loyers d'une année : reçus (propriétaire) ou payés (locataire). */
  rentCents: number;
  /** Vrai quand le loyer vient du « loyer attendu » faute de bail en cours. */
  rentEstimated: boolean;
  /** Charges d'une année qui restent pour Alex. */
  chargesCents: number;
  /** Charges d'une année refacturées au locataire. */
  recoverableCents: number;
  /** Provisions ou forfait de charges d'une année (bail en cours). */
  leaseChargesCents: number;
  /** Propriétaire : loyers moins charges. Locataire : coût total, en négatif. */
  netCents: number;
  /** Prix d'achat et frais ; `null` sans prix. */
  investedCents: number | null;
  grossYieldPct: number | null;
  netYieldPct: number | null;
  runningLeases: number;
};

const pct = (part: number, whole: number | null) => (whole && whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

/**
 * Ce qu'un bien rapporte ou coûte sur une année, au rythme d'aujourd'hui :
 * les baux en cours et les charges actives, ramenés à douze mois. C'est une
 * photo, pas un relevé : ce qui a vraiment été encaissé se lit dans les
 * transactions.
 */
export function yearFigures(property: PropertyFacts, leases: LeaseLine[], charges: ChargeLine[], today: string): YearFigures {
  const running = leases.filter((l) => leaseState(l, today) === "running");
  const active = charges.filter((c) => chargeActive(c, today));
  const leaseRent = running.reduce((sum, l) => sum + l.rentCents * 12, 0);
  const leaseCharges = running.reduce((sum, l) => sum + l.chargesCents * 12, 0);
  const invested = property.priceCents === null ? null : property.priceCents + (property.feesCents ?? 0);

  if (property.role === "tenant") {
    // Le loyer d'un locataire se note dans le bail ; une ligne « Loyer que je paie » sert quand il n'y a pas de bail saisi.
    const other = active.reduce((sum, c) => sum + annualCents(c), 0);
    return {
      rentCents: leaseRent,
      rentEstimated: false,
      chargesCents: other,
      recoverableCents: 0,
      leaseChargesCents: leaseCharges,
      netCents: -(leaseRent + leaseCharges + other),
      investedCents: null,
      grossYieldPct: null,
      netYieldPct: null,
      runningLeases: running.length,
    };
  }

  const estimated = running.length === 0 && !property.usedByMe && (property.expectedRentCents ?? 0) > 0;
  const rent = estimated ? property.expectedRentCents! * 12 : leaseRent;
  const own = active.filter((c) => !c.recoverable).reduce((sum, c) => sum + annualCents(c), 0);
  const recoverable = active.filter((c) => c.recoverable).reduce((sum, c) => sum + annualCents(c), 0);
  const net = rent - own;
  return {
    rentCents: rent,
    rentEstimated: estimated,
    chargesCents: own,
    recoverableCents: recoverable,
    leaseChargesCents: leaseCharges,
    netCents: net,
    investedCents: invested,
    // Un logement qu'Alex habite ne se juge pas à son rendement.
    grossYieldPct: property.usedByMe && rent === 0 ? null : pct(rent, invested),
    netYieldPct: property.usedByMe && rent === 0 ? null : pct(net, invested),
    runningLeases: running.length,
  };
}

/** La part d'Alex d'un montant (indivision), arrondie au centime. */
export function shareOf(cents: number, sharePct: number): number {
  return Math.round((cents * sharePct) / 100);
}

export type PropertyRemark = { tone: "info" | "warning"; text: string };

const DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const formatDay = (day: string) => DAY.format(new Date(`${day}T00:00:00Z`));

/** Ce qui demande un coup d'œil sur un bien : logement vide, bail qui arrive à son terme. Des constats, pas des conseils. */
export function propertyRemarks(property: PropertyFacts, leases: LeaseDates[], today: string, soonDays = 180): PropertyRemark[] {
  if (property.stage !== "actif") return [];
  const remarks: PropertyRemark[] = [];
  const running = leases.filter((l) => leaseState(l, today) === "running");
  if (property.role === "owner" && !property.usedByMe && running.length === 0) {
    const next = leases.filter((l) => leaseState(l, today) === "upcoming").sort((a, b) => a.startsOn.localeCompare(b.startsOn))[0];
    remarks.push({
      tone: "warning",
      text: next
        ? `Aucun bail en cours : le prochain commence le ${formatDay(next.startsOn)}.`
        : "Aucun bail en cours : le logement est vide.",
    });
  }
  for (const lease of running) {
    if (lease.endedOn) {
      remarks.push({ tone: "info", text: `Départ noté le ${formatDay(lease.endedOn)}.` });
      continue;
    }
    if (!lease.endsOn) continue;
    const left = daysBetween(today, lease.endsOn);
    if (left < 0)
      remarks.push({ tone: "warning", text: `Le terme du bail est passé depuis le ${formatDay(lease.endsOn)} : prolongé ou terminé ?` });
    else if (left <= soonDays) remarks.push({ tone: "warning", text: `Le bail arrive à son terme le ${formatDay(lease.endsOn)}.` });
  }
  return remarks;
}

export type PortfolioTotals = {
  owned: number;
  rented: number;
  projects: number;
  /** Part d'Alex, biens possédés et en cours seulement. */
  rentCents: number;
  chargesCents: number;
  netCents: number;
  valueCents: number;
  /** Ce qu'Alex paie par an comme locataire. */
  tenantCostCents: number;
};

/** Le total de la page : les biens en cours seulement, à la part d'Alex ; un projet ne compte dans aucun montant. */
export function portfolio(entries: { property: PropertyFacts; figures: YearFigures }[]): PortfolioTotals {
  const totals: PortfolioTotals = {
    owned: 0,
    rented: 0,
    projects: 0,
    rentCents: 0,
    chargesCents: 0,
    netCents: 0,
    valueCents: 0,
    tenantCostCents: 0,
  };
  for (const { property, figures } of entries) {
    if (property.stage === "projet") totals.projects += 1;
    if (property.stage !== "actif") continue;
    if (property.role === "tenant") {
      totals.rented += 1;
      totals.tenantCostCents += -figures.netCents;
      continue;
    }
    totals.owned += 1;
    // Un loyer attendu n'est pas un loyer reçu : un logement vide ne compte que ses charges.
    const rent = figures.rentEstimated ? 0 : figures.rentCents;
    totals.rentCents += shareOf(rent, property.sharePct);
    totals.chargesCents += shareOf(figures.chargesCents, property.sharePct);
    totals.netCents += shareOf(rent - figures.chargesCents, property.sharePct);
    totals.valueCents += shareOf(property.valueCents ?? property.priceCents ?? 0, property.sharePct);
  }
  return totals;
}

/** « 4,8 % » ; un tiret sans valeur. */
export function formatYield(value: number | null): string {
  return value === null ? "—" : `${value.toLocaleString("fr-BE", { minimumFractionDigits: 1, maximumFractionDigits: 1 })} %`;
}

/** Adresse sur une ligne, avec ce qui est connu. */
export function addressLine(a: { street: string | null; postalCode: string | null; city: string | null; country: string }): string | null {
  const town = [a.postalCode, a.city].filter(Boolean).join(" ");
  const parts = [a.street, town, a.country !== "BE" ? a.country : null].filter(Boolean);
  return parts.length ? parts.join(", ") : null;
}
