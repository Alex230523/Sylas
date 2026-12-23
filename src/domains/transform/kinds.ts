/** Les neuf destinations de « Transformer en… » (Communication V7, 12.2). Pur : partagé par l'écran et le serveur. */
export const TRANSFORM_KINDS = ["task", "event", "note", "expense", "application", "contact", "document", "booking", "sponsor"] as const;
export type TransformKind = (typeof TRANSFORM_KINDS)[number];

export const TRANSFORM_LABELS: Record<TransformKind, string> = {
  task: "Tâche",
  event: "Événement",
  note: "Note",
  expense: "Dépense",
  application: "Candidature",
  contact: "Contact",
  document: "Document administratif",
  booking: "Réservation",
  sponsor: "Opportunité de sponsoring",
};

/** Le module qui reçoit chaque élément : coupé dans les Réglages, la destination n'est pas proposée. */
export const TRANSFORM_MODULE: Record<TransformKind, string> = {
  task: "taches",
  event: "agenda",
  note: "notes",
  expense: "finances",
  application: "taches",
  contact: "crm",
  document: "documents",
  booking: "hall-of-fame",
  sponsor: "mega-hub",
};

export type TransformSource = { type: "mail" | "message"; id: string };
export type TransformLink = { kind: TransformKind; label: string; href: string };

/** Ce que l'écran préremplit ; `missing` nomme ce que la source ne dit pas. */
export type TransformDraft = {
  title: string;
  project: string | null;
  /** Conversation en mode privé : aucun de ses mots n'est recopié dans le formulaire. */
  privateMode: boolean;
  dueOn: string | null;
  date: string | null;
  time: string | null;
  doubts: string[];
  amountEur: number | null;
  text: string;
  person: { givenName: string; familyName: string; email: string; organization: string };
  attachments: { id: string; name: string; status: string | null }[];
  expenses: { id: string; title: string; bookedOn: string; amountEur: number; exact: boolean }[];
  calendars: { id: string; label: string; shared: boolean; preferred: boolean }[];
};

export type TransformOption = {
  kind: TransformKind;
  label: string;
  /** Pourquoi la destination n'est pas utilisable ici ; null : utilisable. */
  unavailable: string | null;
  /** Déjà fait depuis cette source : l'ouvrir plutôt que recommencer. */
  existing: TransformLink[];
  missing: string[];
};

export type TransformProposal = { source: TransformSource; draft: TransformDraft; options: TransformOption[] };
