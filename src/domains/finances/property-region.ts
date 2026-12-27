import type { LeaseKind, Region } from "./property-format";

/**
 * Repères par région pour un bail d'habitation (ADR 0072) : enregistrement du
 * bail et indexation du loyer, à Bruxelles et en Wallonie.
 *
 * Ce sont des repères tirés des pages officielles relues le jour indiqué, pas
 * un avis juridique : SYLAS montre la règle générale, le calcul de la formule
 * de base, et renvoie vers la source et le calculateur officiel. Dès qu'une
 * formule adaptée s'applique (logement énergivore, bail ancien), il le dit et
 * ne prétend pas la calculer.
 */
export const RULES_CHECKED_ON = "2026-12-27";

export const SOURCES = {
  bruxelles: {
    indexation: "https://be.brussels/fr/logement/location/bail-dhabitation/indexation-des-loyers",
    correction:
      "https://be.brussels/fr/logement/location/bail-dhabitation/indexation-des-loyers/indexation-des-loyers-avec-facteur-de-correction",
    registration: "https://be.brussels/fr/logement/location/bail-dhabitation/enregistrement-bail-dhabitation",
  },
  wallonie: {
    indexation: "https://wallonie.be/fr/demarches/indexer-un-loyer",
    correction: "https://wallonie.be/fr/demarches/indexer-un-loyer",
    registration: "https://fin.belgium.be/fr/particuliers/habitation/louer-donner-location/contrat-bail",
  },
  /** Indice santé publié chaque mois par l'office belge de statistique. */
  statbel: "https://statbel.fgov.be/fr/themes/prix-la-consommation/indice-sante",
  /** Calculateur de loyer de Statbel (page en anglais ; il vaut pour les PEB A, B, C, et D à Bruxelles). */
  calculator: "https://statbel.fgov.be/en/rent",
  myRent: "https://finances.belgium.be/fr/E-services/MyRent",
} as const;

export const PEB_CLASSES = ["A++", "A+", "A", "B", "C", "D", "E", "F", "G"] as const;
export type PebClass = (typeof PEB_CLASSES)[number];

/** Régions dont SYLAS décrit les règles. Ailleurs (Flandre, étranger), il ne dit rien. */
export type RuledRegion = "bruxelles" | "wallonie";
export const isRuledRegion = (region: Region | null, country: string): region is RuledRegion =>
  country === "BE" && (region === "bruxelles" || region === "wallonie");

/** Baux d'habitation : les seuls que ces repères concernent (pas un commerce ni un garage). */
const HOUSING: readonly LeaseKind[] = ["residence_principale", "courte_duree", "etudiant", "colocation"];
export const isHousingLease = (kind: LeaseKind) => HOUSING.includes(kind);

const pad = (n: number) => String(n).padStart(2, "0");
const parts = (day: string) => day.split("-").map(Number) as [number, number, number];
const lastDay = (year: number, month: number) => new Date(Date.UTC(year, month, 0)).getUTCDate();

/** Le même jour `months` mois plus tard, ramené au dernier jour du mois s'il n'existe pas (31 → 30). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = parts(day);
  const index = y * 12 + (m - 1) + months;
  const year = Math.floor(index / 12);
  const month = (index % 12) + 1;
  return `${year}-${pad(month)}-${pad(Math.min(d, lastDay(year, month)))}`;
}

/** Le mois (AAAA-MM) qui précède celui d'une date. */
export function monthBefore(day: string): string {
  return addMonths(`${day.slice(0, 7)}-01`, -1).slice(0, 7);
}

/** Délai d'enregistrement d'un bail d'habitation : deux mois après la signature, à la charge du bailleur, gratuit. */
export const REGISTRATION_MONTHS = 2;

export type RegistrationState =
  | { state: "done"; on: string }
  | { state: "due"; deadline: string }
  | { state: "late"; deadline: string }
  /** Sans date de signature, SYLAS ne peut pas donner de délai. */
  | { state: "unknown" };

export function registrationState(lease: { signedOn: string | null; registeredOn: string | null }, today: string): RegistrationState {
  if (lease.registeredOn) return { state: "done", on: lease.registeredOn };
  if (!lease.signedOn) return { state: "unknown" };
  const deadline = addMonths(lease.signedOn, REGISTRATION_MONTHS);
  return deadline < today ? { state: "late", deadline } : { state: "due", deadline };
}

/** L'anniversaire de l'entrée en vigueur le plus récent (aujourd'hui compris), ou `null` avant le premier. */
export function lastAnniversary(startsOn: string, today: string): string | null {
  const [y] = parts(today);
  const [sy] = parts(startsOn);
  for (let year = y; year > sy; year -= 1) {
    const day = addMonths(startsOn, (year - sy) * 12);
    if (day <= today) return day;
  }
  return null;
}

/** Le prochain anniversaire de l'entrée en vigueur, strictement après aujourd'hui. */
export function nextAnniversary(startsOn: string, today: string): string {
  const [sy] = parts(startsOn);
  const [y] = parts(today);
  for (let year = Math.max(y, sy + 1); ; year += 1) {
    const day = addMonths(startsOn, (year - sy) * 12);
    if (day > today) return day;
  }
}

/**
 * Formule de base, la même à Bruxelles et en Wallonie :
 * loyer de base × nouvel indice santé ÷ indice santé de départ, au centime.
 */
export function indexedRentCents(baseRentCents: number, baseIndex: number, newIndex: number): number {
  return baseIndex > 0 ? Math.round((baseRentCents * newIndex) / baseIndex) : baseRentCents;
}

export type IndexationFormula =
  /** La formule de base donne le loyer indexé. */
  | "standard"
  /** Bruxelles : bail entré en vigueur avant le 14 octobre 2022 et PEB E, F ou G — le résultat se multiplie par un facteur de correction. */
  | "bruxelles_correction"
  /** Wallonie : bail commencé avant le 1er novembre 2022 et PEB autre que A, B ou C — loyer et indice de départ adaptés. */
  | "wallonie_adaptee"
  /** Le certificat PEB n'est pas noté : SYLAS ne sait pas quelle formule s'applique. */
  | "peb_inconnu";

const BRUSSELS_CORRECTION_BEFORE = "2022-10-14";
const WALLONIA_ADAPTED_BEFORE = "2022-11-01";

/** Quelle formule s'applique, d'après la région, le début du bail et le PEB noté sur la fiche. */
export function indexationFormula(region: RuledRegion, startsOn: string, peb: PebClass | null): IndexationFormula {
  const old = startsOn < (region === "bruxelles" ? BRUSSELS_CORRECTION_BEFORE : WALLONIA_ADAPTED_BEFORE);
  if (!old) return "standard";
  if (!peb) return "peb_inconnu";
  if (region === "bruxelles") return peb === "E" || peb === "F" || peb === "G" ? "bruxelles_correction" : "standard";
  return ["A++", "A+", "A", "B", "C"].includes(peb) ? "standard" : "wallonie_adaptee";
}

export type IndexationCheck = { ok: boolean | null; text: string };

/**
 * Les conditions pour indexer, avec ce que SYLAS sait de chacune (`null` : il
 * ne peut pas le savoir, à Alex de vérifier dans son contrat).
 */
export function indexationConditions(
  region: RuledRegion,
  lease: { registeredOn: string | null },
  property: { pebClass: PebClass | null; pebValidUntil: string | null },
  today: string,
): IndexationCheck[] {
  const checks: IndexationCheck[] = [
    {
      ok: Boolean(lease.registeredOn),
      text: lease.registeredOn ? "Le bail est enregistré." : "Le bail doit être enregistré : date d'enregistrement non notée.",
    },
    { ok: null, text: "Le bail est écrit et n'exclut pas l'indexation : à vérifier dans le contrat." },
    { ok: null, text: "Une fois par an, au plus tôt à la date anniversaire de l'entrée en vigueur, sur demande écrite." },
  ];
  if (region === "bruxelles") {
    const valid = property.pebClass !== null && (!property.pebValidUntil || property.pebValidUntil >= today);
    checks.splice(1, 0, {
      ok: property.pebClass === null ? false : valid,
      text:
        property.pebClass === null
          ? "Un certificat PEB valide doit avoir été remis au locataire : PEB non noté sur la fiche."
          : valid
            ? "Un certificat PEB valide est noté sur la fiche ; il doit avoir été remis au locataire."
            : "Le certificat PEB noté est expiré : un nouveau doit être remis au locataire avant d'indexer.",
    });
  }
  return checks;
}

export type IndexationMonths = {
  /** Mois de l'indice de départ : celui qui précède la signature ; `null` sans date de signature. */
  baseMonth: string | null;
  /** Anniversaire sur lequel porte l'indexation : le dernier passé, sinon le prochain. */
  anniversary: string;
  /** Vrai quand l'anniversaire est encore à venir : l'indexation ne peut pas encore être demandée. */
  upcoming: boolean;
  /** Mois du nouvel indice : celui qui précède l'anniversaire. */
  newMonth: string;
};

export function indexationMonths(lease: { startsOn: string; signedOn: string | null }, today: string): IndexationMonths {
  const last = lastAnniversary(lease.startsOn, today);
  const anniversary = last ?? nextAnniversary(lease.startsOn, today);
  return {
    baseMonth: lease.signedOn ? monthBefore(lease.signedOn) : null,
    anniversary,
    upcoming: last === null,
    newMonth: monthBefore(anniversary),
  };
}

/**
 * Faut-il rappeler l'indexation ? Oui du mois qui précède l'anniversaire
 * jusqu'à trois mois après (à Bruxelles, une demande ne remonte que trois mois
 * en arrière), tant qu'aucune indexation n'est notée pour cet anniversaire.
 */
export function indexationDue(lease: { startsOn: string; lastIndexedOn: string | null }, today: string): string | null {
  const next = nextAnniversary(lease.startsOn, today);
  if (addMonths(next, -1) <= today) return next;
  const last = lastAnniversary(lease.startsOn, today);
  if (!last || addMonths(last, 3) < today) return null;
  return lease.lastIndexedOn && lease.lastIndexedOn >= last ? null : last;
}

const DAY = new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
const formatDay = (day: string) => DAY.format(new Date(`${day}T00:00:00Z`));
const MONTH = new Intl.DateTimeFormat("fr-BE", { month: "long", year: "numeric", timeZone: "UTC" });
/** « février 2027 ». */
export const monthLabel = (month: string) => MONTH.format(new Date(`${month}-01T00:00:00Z`));

export type RegionRemark = { tone: "info" | "warning"; text: string };

type RemarkLease = {
  kind: LeaseKind;
  startsOn: string;
  endedOn: string | null;
  signedOn: string | null;
  registeredOn: string | null;
  lastIndexedOn: string | null;
};

/**
 * Ce que les repères de la région font remarquer sur les baux d'habitation en
 * cours d'un bien : un enregistrement à faire ou en retard, une indexation
 * possible. Rien hors de Bruxelles et de la Wallonie, rien pour un projet.
 */
export function regionRemarks(
  property: { region: Region | null; country: string; stage: string; role: "owner" | "tenant" },
  leases: RemarkLease[],
  today: string,
): RegionRemark[] {
  if (property.stage !== "actif" || !isRuledRegion(property.region, property.country)) return [];
  const remarks: RegionRemark[] = [];
  for (const lease of leases) {
    if (!isHousingLease(lease.kind) || lease.startsOn > today || (lease.endedOn && lease.endedOn < today)) continue;
    const registration = registrationState(lease, today);
    if (registration.state === "late")
      remarks.push({
        tone: "warning",
        text: `Bail signé le ${formatDay(lease.signedOn!)} : l'enregistrement était à faire avant le ${formatDay(registration.deadline)}.`,
      });
    else if (registration.state === "due")
      remarks.push({
        tone: "info",
        text: `Bail à enregistrer avant le ${formatDay(registration.deadline)} (deux mois après la signature).`,
      });
    const due = indexationDue(lease, today);
    if (due && property.role === "owner")
      remarks.push({
        tone: "info",
        text:
          due > today
            ? `Anniversaire du bail le ${formatDay(due)} : le loyer pourra être indexé.`
            : `Anniversaire du bail passé le ${formatDay(due)} : le loyer peut être indexé.`,
      });
  }
  return remarks;
}
