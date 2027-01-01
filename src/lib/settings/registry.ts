/**
 * Le registre des réglages (01/01/2027, demande d'Alex) : toutes les pages de réglage, rangées en sept groupes, avec
 * les mots qui permettent de les trouver. L'accueil des Réglages et sa recherche lisent cette liste ; un test refuse
 * une page de réglage qui n'y est pas, ou qui y est deux fois.
 *
 * Règles (docs/cahier-des-charges/reglages.md) : sept groupes au plus ; un réglage n'a qu'un endroit (ailleurs, un
 * lien) ; une nouvelle page entre dans un groupe existant.
 */
export const SETTING_GROUPS = [
  { id: "moi", label: "Moi", text: "Mon compte, mon écran, mes alertes." },
  { id: "comptes", label: "Comptes et services", text: "Ce que SYLAS lit ou alimente. Un service, une ligne." },
  { id: "ia", label: "IA et agents", text: "Ce que Claude peut lire, faire et dépenser." },
  { id: "modules", label: "Modules", text: "Les réglages propres à un écran de SYLAS." },
  { id: "appareils", label: "Raccourcis et appareils", text: "iPhone, Siri, boutons, le Mac." },
  { id: "partage", label: "Partage", text: "Ce que d'autres voient." },
  { id: "systeme", label: "Données et système", text: "Importer, diagnostiquer, automatiser." },
] as const;

export type SettingGroupId = (typeof SETTING_GROUPS)[number]["id"];

export type SettingPage = {
  href: string;
  title: string;
  /** Ce qu'on règle là, en une phrase. */
  text: string;
  group: SettingGroupId;
  /** Les mots qu'Alex taperait pour trouver ce réglage, en plus du titre et de la phrase. */
  keywords: readonly string[];
  /** Les connecteurs dont l'état résume cette page (« 2 branchés », « À réautoriser »). */
  connectors?: readonly string[];
};

export const SETTING_PAGES: readonly SettingPage[] = [
  // ── Moi
  {
    href: "/reglages/apparence",
    title: "Apparence",
    text: "Thème clair, sombre ou système, fond intégré ou image à toi, transparence des panneaux.",
    group: "moi",
    keywords: ["thème", "nuit", "sombre", "fond", "givre", "couleur"],
  },
  {
    href: "/reglages/securite",
    title: "Sécurité",
    text: "Passkeys, second facteur TOTP, codes de récupération, sessions, mot de passe.",
    group: "moi",
    keywords: ["passkey", "mot de passe", "totp", "code", "session", "connexion"],
  },
  {
    href: "/reglages/notifications",
    title: "Notifications",
    text: "Recevoir les alertes de SYLAS sur cet appareil (iPhone installé en PWA).",
    group: "moi",
    keywords: ["alerte", "push", "iphone", "pwa"],
  },
  {
    href: "/reglages/contextes",
    title: "Contextes",
    text: "Perso, Tigerstorm, Parasport Manager, Prêt, Volte, Homestead, Santé…",
    group: "moi",
    keywords: ["casquette", "projet", "couleur", "perso"],
  },
  // ── Comptes et services
  {
    href: "/reglages/mails",
    title: "Mails",
    text: "Applications Google et Microsoft, boîtes branchées (Gmail, Workspace de Prêt, Outlook).",
    group: "comptes",
    keywords: ["boîte", "gmail", "outlook", "signature", "style", "règle", "classement", "bloqué", "expéditeur", "anciens"],
    connectors: ["gmail", "outlook-graph"],
  },
  {
    href: "/reglages/agenda",
    title: "Agenda",
    text: "Apple Calendar (deux sens), Parasport Manager, contexte et calendrier par défaut.",
    group: "comptes",
    keywords: ["calendrier", "icloud", "google", "apple", "événement"],
    connectors: ["icloud-caldav", "google-caldav", "pcm-calendar"],
  },
  {
    href: "/reglages/contacts",
    title: "Contacts",
    text: "Contacts iCloud dans les deux sens, carnets, envois vers l'iPhone.",
    group: "comptes",
    keywords: ["carnet", "icloud", "linkedin", "adresse"],
    connectors: ["icloud-carddav"],
  },
  {
    href: "/reglages/messages",
    title: "Messages",
    text: "Brancher Slack et consulter son état de synchronisation.",
    group: "comptes",
    keywords: ["slack", "beeper", "relève", "alerte", "tranquillité", "traduction", "vocal", "transcription", "whatsapp"],
    connectors: ["slack"],
  },
  {
    href: "/reglages/finances",
    title: "Finances",
    text: "Actual Budget (un budget par entité), accès bancaires, classement des transactions par Claude.",
    group: "comptes",
    keywords: ["actual", "banque", "budget", "transaction", "classement"],
    connectors: ["actual-budget"],
  },
  {
    href: "/reglages/sport",
    title: "Sport",
    text: "Apple Santé (Health Auto Export), arrivée à la salle par un Raccourci, Strava affiché.",
    group: "comptes",
    keywords: ["santé", "apple santé", "strava", "garmin", "salle", "basic-fit", "health auto export"],
    connectors: ["strava", "garmin"],
  },
  {
    href: "/reglages/documents",
    title: "Documents",
    text: "Paperless-ngx (factures, contrats, garanties) et coffre chiffré.",
    group: "comptes",
    keywords: ["paperless", "coffre", "ticket", "papiers d'identité", "lecture par claude", "facture"],
    connectors: ["paperless"],
  },
  {
    href: "/reglages/photos",
    title: "Photos et carte",
    text: "Immich (photos des voyages, sur le NAS) et la carte du monde hors ligne.",
    group: "comptes",
    keywords: ["immich", "photo", "voyage", "hors ligne"],
    connectors: ["immich"],
  },
  {
    href: "/reglages/maison",
    title: "Maison",
    text: "Home Assistant (sur le NAS), scènes de la soirée Streameo et du mode absence, réponse automatique des voyages.",
    group: "comptes",
    keywords: ["home assistant", "scène", "absence", "soirée", "domotique"],
    connectors: ["home-assistant"],
  },
  {
    href: "/reglages/streameo",
    title: "Streameo",
    text: "Adresse de Streameo et contrat : ce que Streameo envoie à SYLAS, avec quel jeton.",
    group: "comptes",
    keywords: ["film", "lecture", "contrat", "jeton"],
    connectors: ["streameo"],
  },
  {
    href: "/reglages/hub",
    title: "Applications",
    text: "Applications branchées par le contrat SYLAS, GitHub en lecture seule.",
    group: "comptes",
    keywords: ["méga hub", "prêt", "volte", "parasport", "github", "contrat"],
    connectors: ["sylas-contract", "github"],
  },
  {
    href: "/connecteurs",
    title: "Centre des connecteurs",
    text: "L'état de chaque source branchée, ce qui n'est pas passé, relancer ou réautoriser.",
    group: "comptes",
    keywords: ["connecteur", "synchronisation", "échec", "relancer", "réautoriser", "panne"],
  },
  // ── IA et agents
  {
    href: "/reglages/ia",
    title: "IA",
    text: "Clé Claude, dépense par usage, derniers appels, lieu de la météo.",
    group: "ia",
    keywords: ["claude", "clé", "modèle", "fournisseur", "plafond", "météo", "anthropic"],
  },
  {
    href: "/reglages/budget",
    title: "Budget",
    text: "Plafond mensuel en euros (serveur, stockage, IA), coûts fixes, prix des modèles.",
    group: "ia",
    keywords: ["plafond", "coût", "euro", "dépense", "prix"],
  },
  {
    href: "/reglages/agents",
    title: "Agents",
    text: "Claude Desktop et Claude Code : jetons, modules ouverts, règles par action, journal, arrêt général.",
    group: "ia",
    keywords: ["claude desktop", "claude code", "mcp", "jeton", "arrêt général", "validation"],
  },
  // ── Modules
  {
    href: "/reglages/taches",
    title: "Tâches",
    text: "Catégories, modèles de préparation et de suivi, échéances récurrentes.",
    group: "modules",
    keywords: ["catégorie", "modèle", "échéance", "récurrent"],
  },
  {
    href: "/reglages/notes",
    title: "Notes",
    text: "Recherche par le sens (service local d'empreintes) et Raccourci « Mémo pour SYLAS ».",
    group: "modules",
    keywords: ["mémo", "vocal", "recherche", "empreinte"],
  },
  {
    href: "/reglages/carte",
    title: "Fond de carte",
    text: "Installation guidée de la carte hors ligne : ce que SYLAS trouve dans le dossier, ce qui manque, quoi faire.",
    group: "modules",
    keywords: ["carte", "hors ligne", "atlas", "voyages", "polices", "tuiles"],
  },
  {
    href: "/reglages/modules",
    title: "Modules",
    text: "Les 20 modules du plan directeur, leur lot et leur interrupteur.",
    group: "modules",
    keywords: ["interrupteur", "afficher", "masquer", "menu", "feuille de route"],
  },
  // ── Raccourcis et appareils
  {
    href: "/reglages/raccourcis",
    title: "Raccourcis iOS",
    text: "« Dis Siri, note dans SYLAS… » et « Dis Siri, SYLAS » : jetons et mode d'emploi.",
    group: "appareils",
    keywords: ["siri", "jeton", "iphone", "bouton", "nfc", "consommable", "range ce ticket", "capture"],
  },
  // ── Partage
  {
    href: "/reglages/proches",
    title: "Proches",
    text: "Inviter cinq proches au plus, choisir les espaces partagés, retirer un accès.",
    group: "partage",
    keywords: ["inviter", "famille", "espace", "accès", "calendrier commun"],
  },
  {
    href: "/inventaire/wishlist",
    title: "Liens de la wishlist",
    text: "Partager la wishlist par un lien, sans compte ; retirer un lien.",
    group: "partage",
    keywords: ["lien public", "cadeau", "partager", "envies"],
  },
  // ── Données et système
  {
    href: "/reglages/imports",
    title: "Exports de tes services",
    text: "Netflix, Amazon, Uber et Bolt : ce que tu as vu, commandé et les villes de tes trajets, tiré de la copie de tes données (RGPD).",
    group: "systeme",
    keywords: ["import", "netflix", "amazon", "uber", "bolt", "rgpd"],
  },
  {
    href: "/reglages/journaux",
    title: "Journaux de SYLAS",
    text: "Journal d'événements et journal d'audit : ce qui s'est passé, qui a fait quoi.",
    group: "systeme",
    keywords: ["audit", "événement", "historique", "trace"],
  },
  {
    href: "/reglages/systeme",
    title: "Système",
    text: "Santé des services, journal d'événements, contextes, feuille de route et connecteurs.",
    group: "systeme",
    keywords: ["santé", "version", "pages lentes", "navigateur", "diagnostic", "mise à jour"],
  },
  {
    href: "/automatisations",
    title: "Automatisations",
    text: "Ce que SYLAS fait tout seul, à quelle heure, et ce qui a tourné.",
    group: "systeme",
    keywords: ["automatique", "briefing", "tâche planifiée", "worker"],
  },
];

/** Minuscules, sans accents : « Sécurité » se trouve en tapant « securite ». */
export function foldSearch(text: string): string {
  return text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/** Les pages dont le titre, la phrase ou un mot-clé contient tous les mots tapés. Sans mot : toutes. */
export function searchSettings(query: string, pages: readonly SettingPage[] = SETTING_PAGES): SettingPage[] {
  const words = foldSearch(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...pages];
  return pages.filter((page) => {
    const haystack = foldSearch([page.title, page.text, ...page.keywords].join(" "));
    return words.every((word) => haystack.includes(word));
  });
}

export type SettingState = { tone: "ok" | "warning" | "critical" | "unknown"; label: string };

type ConnectorState = { kind: string; enabled: boolean; status: "never" | "ok" | "error" | "needs_auth" };

/**
 * L'état d'une page, en quelques mots, d'après ses connecteurs. Le pire l'emporte : une boîte à réautoriser se voit
 * même si deux autres vont bien. Une page sans connecteur n'a pas d'état ici.
 */
export function settingState(page: SettingPage, connectors: readonly ConnectorState[]): SettingState | null {
  if (!page.connectors) return null;
  const mine = connectors.filter((c) => c.enabled && page.connectors!.includes(c.kind));
  if (mine.length === 0) return { tone: "unknown", label: "Pas branché" };
  const count = mine.length > 1 ? `${mine.length} branchés` : "Branché";
  if (mine.some((c) => c.status === "needs_auth")) return { tone: "critical", label: `${count} · à réautoriser` };
  if (mine.some((c) => c.status === "error")) return { tone: "warning", label: `${count} · en échec` };
  if (mine.every((c) => c.status === "never")) return { tone: "unknown", label: `${count} · jamais synchronisé` };
  return { tone: "ok", label: count };
}
