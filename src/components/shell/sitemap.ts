/**
 * Plan du site : les sections du menu, leurs modules et les pages de chaque
 * module. Une seule source pour le menu latéral (sections dépliables) et les
 * onglets d'un module : avant, chaque module tenait sa liste d'onglets, et
 * le menu alignait vingt-deux entrées sur une ligne.
 */
export type SitePage = {
  href: string;
  label: string;
  /** Sous-parties d'une page (les vues du plan 3D, par exemple) : dans le menu seulement. */
  parts?: readonly { href: string; label: string }[];
  /** D'autres adresses rangées sous cet onglet (les fiches des livres sous Bibliothèque, par exemple). */
  also?: readonly string[];
};
export type SiteModule = { id: string; label: string; href: string; pages: readonly SitePage[] };
export type SiteSection = { id: string; label: string; modules: readonly SiteModule[] };

const single = (id: string, label: string, href: string): SiteModule => ({ id, label, href, pages: [{ href, label }] });

const PLAN_PARTS = [
  { href: "/homestead/plan", label: "Plan" },
  { href: "/homestead/plan?vue=eau", label: "Eau" },
  { href: "/homestead/plan?vue=electricite", label: "Électricité" },
  { href: "/homestead/plan?vue=chaleur", label: "Chaleur" },
  { href: "/homestead/plan?vue=dechets", label: "Déchets" },
] as const;

/**
 * Les entrées du quotidien, en haut du menu latéral, au-dessus des sections
 * (plan unique, étape 02, 18/12/2026) : Mails, Messages puis Contacts (décision d'Alex du 19/12) ; Projets une
 * seule fois. « Déposer » a rejoint Documents, Courses la Maison ; il n'y a
 * plus de section « Organisation » (ses modules sont ici).
 */
export type QuickLink = {
  href: string;
  label: string;
  /** Le compteur affiché à droite : notifications non lues, ou mails à traiter. */
  count?: "notifications" | "mails" | "messages";
};
export const QUICK_LINKS: readonly QuickLink[] = [
  { href: "/", label: "Aujourd'hui", count: "notifications" },
  { href: "/agenda", label: "Agenda" },
  { href: "/taches", label: "Tâches" },
  { href: "/mails", label: "Mails", count: "mails" },
  // Décision d'Alex du 19/12/2026 : Messages entre Mails et Contacts (remplace « Contacts juste sous Mails » du plan 02).
  { href: "/messages", label: "Messages", count: "messages" },
  { href: "/contacts", label: "Contacts" },
  { href: "/notes", label: "Notes" },
  // Les projets et leurs applications (Parasport Manager, Prêt, Volte, GitHub) : la seule entrée Projets du menu.
  { href: "/hub", label: "Projets" },
];

/**
 * Les modules des entrées du quotidien : jamais montrés en section, mais leurs
 * onglets (Tâches › Projets, Mails › Newsletters…) en ont besoin.
 */
export const DAILY: SiteSection = {
  id: "quotidien",
  label: "Au quotidien",
  modules: [
    {
      id: "taches",
      label: "Tâches",
      href: "/taches",
      pages: [
        { href: "/taches", label: "Aujourd'hui" },
        // La vue métier des projets de tâches, distincte de l'entrée Projets (/hub).
        { href: "/taches/projets", label: "Projets" },
      ],
    },
    {
      id: "agenda",
      label: "Agenda",
      href: "/agenda",
      pages: [
        { href: "/agenda", label: "Agenda" },
        // Demande d'Alex du 1er janvier 2027 : les trajets du quotidien et les trains vivent avec l'agenda (ADR 0085).
        { href: "/agenda/trajets", label: "Trajets et lieux" },
      ],
    },
    {
      id: "mails",
      label: "Mails",
      href: "/mails",
      pages: [
        { href: "/mails", label: "À traiter" },
        { href: "/mails/digest", label: "Newsletters" },
      ],
    },
    single("messages", "Messages", "/messages"),
    {
      id: "contacts",
      label: "Contacts",
      href: "/contacts",
      pages: [
        { href: "/contacts", label: "Personnes" },
        { href: "/contacts/organisations", label: "Organisations" },
        { href: "/contacts/reseau", label: "Ma carte" },
        { href: "/contacts/reseau/chemins", label: "Qui connaît qui" },
        { href: "/contacts/competences", label: "Compétences" },
        { href: "/contacts/carte", label: "Ma carte : lieux" },
      ],
    },
    {
      id: "notes",
      label: "Notes",
      href: "/notes",
      pages: [
        { href: "/notes", label: "Notes" },
        { href: "/notes/graphe", label: "Graphe" },
        { href: "/notes/modeles", label: "Modèles" },
        { href: "/notes/citations", label: "Citations" },
      ],
    },
    single("hub", "Projets", "/hub"),
  ],
};

export const SITE: readonly SiteSection[] = [
  {
    id: "sante",
    label: "Santé et forme",
    modules: [
      {
        id: "sante",
        label: "Santé",
        href: "/sante",
        pages: [
          { href: "/sante", label: "Tableau de bord" },
          { href: "/sante/dossier", label: "Dossier médical" },
          { href: "/sante/prises", label: "Prises" },
          { href: "/sante/mesures", label: "Mesures" },
          { href: "/sante/appareils", label: "Appareils" },
          { href: "/sante/genome", label: "Génome" },
        ],
      },
      {
        id: "sport",
        label: "Sport",
        href: "/sport",
        pages: [
          // Refonte du 30/12/2026 : un onglet par activité. Plan, Conseils, Progrès, Matériel et Journal sont des
          // sous-onglets d'Aperçu (src/components/sport/sub-tabs.tsx) ; leurs adresses ne changent pas.
          { href: "/sport", label: "Aperçu" },
          { href: "/sport/salle", label: "Salle" },
          { href: "/sport/course", label: "Course" },
          { href: "/sport/calisthenie", label: "Calisthénie" },
          { href: "/sport/treks", label: "Trek" },
          { href: "/sport/autres", label: "Autres" },
        ],
      },
      {
        id: "journal",
        label: "Journal",
        href: "/journal",
        pages: [
          { href: "/journal", label: "Aujourd'hui" },
          { href: "/journal/habitudes", label: "Habitudes" },
          { href: "/journal/historique", label: "Historique" },
        ],
      },
    ],
  },
  {
    id: "argent",
    label: "Argent et papiers",
    modules: [
      {
        id: "finances",
        label: "Finances",
        href: "/finances",
        pages: [
          { href: "/finances", label: "Vue d'ensemble" },
          { href: "/finances/transactions", label: "Transactions" },
          { href: "/finances/revue", label: "Revue du mois" },
          { href: "/finances/biens", label: "Biens immobiliers" },
        ],
      },
      {
        id: "documents",
        label: "Documents",
        href: "/documents",
        pages: [
          { href: "/documents", label: "Documents" },
          // Le vrac (une liste, un contrat) : Claude lit, SYLAS propose (17/12) ; rangé ici depuis l'étape 02.
          { href: "/deposer", label: "Déposer" },
        ],
      },
    ],
  },
  {
    id: "maison",
    label: "Maison",
    modules: [
      {
        id: "maison",
        label: "Chez moi",
        href: "/maison",
        pages: [
          { href: "/maison", label: "Appareils" },
          { href: "/maison/plan", label: "Plan 3D" },
        ],
      },
      single("courses", "Courses", "/courses"),
      {
        id: "inventaire",
        label: "Inventaire",
        href: "/inventaire",
        pages: [
          { href: "/inventaire", label: "Vue d'ensemble" },
          // 30/12/2026 (demande d'Alex) : les livres vivent dans Bibliothèque ; Prêts et « Pour l'assurance » sont des
          // sous-onglets d'Objets. Leurs adresses restent, pour les liens des notifications.
          { href: "/inventaire/bibliotheque", label: "Bibliothèque", also: ["/inventaire/livres"] },
          { href: "/inventaire/objets", label: "Inventaire", also: ["/inventaire/prets", "/inventaire/assurance"] },
          { href: "/inventaire/consommables", label: "Consommables" },
          { href: "/inventaire/logements", label: "Logements" },
          { href: "/inventaire/wishlist", label: "Wishlist" },
          { href: "/inventaire/demenagement", label: "Déménagement" },
        ],
      },
      {
        id: "homestead",
        label: "Homestead",
        href: "/homestead",
        pages: [
          { href: "/homestead", label: "Vue d'ensemble" },
          { href: "/homestead/plan", label: "Plan 3D", parts: PLAN_PARTS },
          { href: "/homestead/trouvailles", label: "Trouvailles" },
          { href: "/homestead/potager", label: "Potager" },
          { href: "/homestead/terrains", label: "Terrains" },
          { href: "/homestead/dossier", label: "Dossier de transmission" },
        ],
      },
    ],
  },
  {
    id: "souvenirs",
    label: "Souvenirs et loisirs",
    modules: [
      {
        id: "voyages",
        label: "Voyages",
        href: "/voyages",
        pages: [
          // Les séjours se gèrent ici (règle des catégories : Vacances n'est pas un projet).
          { href: "/voyages", label: "Vacances" },
          { href: "/voyages/carte", label: "Carte" },
          { href: "/voyages/lieux", label: "Lieux" },
          { href: "/voyages/souhaits", label: "Souhaits" },
          { href: "/voyages/chronologie", label: "Chronologie" },
          { href: "/voyages/statistiques", label: "Statistiques" },
          { href: "/voyages/reseau", label: "Réseau" },
          { href: "/voyages/bilan", label: "Mon année" },
          { href: "/voyages/imports", label: "Sources et imports" },
        ],
      },
      {
        // Objectifs (ADR 0074) : le module garde son identifiant ; le Hall of Fame en est le dernier onglet et garde ses adresses.
        id: "hall-of-fame",
        label: "Objectifs",
        href: "/objectifs",
        pages: [
          { href: "/objectifs", label: "Aperçu" },
          { href: "/objectifs/pilotage", label: "Pilotage" },
          { href: "/objectifs/perso", label: "Perso" },
          { href: "/objectifs/sport", label: "Sport" },
          { href: "/objectifs/carriere", label: "Carrière" },
          { href: "/objectifs/finance", label: "Finance" },
          { href: "/hall-of-fame", label: "Hall of Fame" },
        ],
      },
      single("streameo", "Streameo", "/streameo"),
    ],
  },
  {
    id: "sylas",
    label: "SYLAS",
    modules: [
      {
        id: "assistant",
        label: "Assistant",
        href: "/assistant",
        pages: [
          { href: "/assistant", label: "Parler à SYLAS" },
          { href: "/assistant/textes", label: "Briefings et revues" },
        ],
      },
      single("automatisations", "Automatisations", "/automatisations"),
      single("connecteurs", "Connecteurs", "/connecteurs"),
      {
        id: "reglages",
        label: "Réglages",
        href: "/reglages",
        pages: [
          { href: "/reglages", label: "Réglages" },
          { href: "/reglages/systeme", label: "Système" },
        ],
      },
    ],
  },
];

/** Le chemin (sans requête) est-il celui de `href` ou une page en dessous ? */
function within(pathname: string, href: string): boolean {
  const path = href.split("?")[0]!;
  return pathname === path || pathname.startsWith(`${path}/`);
}

/** Le module de la page courante : celui dont l'adresse est le plus long début du chemin. */
export function moduleOf(pathname: string): { section: SiteSection; module: SiteModule } | null {
  let best: { section: SiteSection; module: SiteModule; length: number } | null = null;
  for (const section of [DAILY, ...SITE]) {
    for (const mod of section.modules) {
      for (const href of [mod.href, ...mod.pages.map((p) => p.href)]) {
        if (within(pathname, href) && (!best || href.length > best.length)) best = { section, module: mod, length: href.length };
      }
    }
  }
  return best && { section: best.section, module: best.module };
}

/** L'onglet courant d'un module : la page dont l'adresse est le plus long début du chemin (une fiche reste sous sa liste). */
export function currentPage(module: SiteModule, pathname: string): SitePage | null {
  let best: SitePage | null = null;
  let bestLength = 0;
  for (const page of module.pages) {
    const match = [page.href, ...(page.also ?? [])].filter((href) => within(pathname, href)).sort((a, b) => b.length - a.length)[0];
    if (match && (!best || match.length > bestLength)) {
      best = page;
      bestLength = match.length;
    }
  }
  return best;
}
