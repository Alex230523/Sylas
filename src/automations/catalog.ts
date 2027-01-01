import type { EventType } from "../lib/events/catalog";
import type { Purpose } from "../ai/models";
import type { Schedule } from "./schedule";

/**
 * Catalogue des automatisations FOURNIES par SYLAS (centre d'automatisations,
 * ADR 0020). Fichier pur : ce que chaque règle fait, quand, ce qu'elle exige
 * et ce qu'elle coûte — c'est ce que montre l'écran /automatisations. Le code
 * qui agit est dans builtin.ts, sous le même identifiant.
 *
 * Une règle dont un module requis est coupé ne tourne pas. Alex peut couper
 * chaque règle et changer l'horaire des règles programmées ; il ne peut pas
 * en changer l'action (pour cela : une règle à lui, rules.ts).
 */
export type BuiltinRule = {
  id: string;
  name: string;
  /** Ce que fait la règle, en une ou deux phrases. */
  description: string;
  lot: number;
  /** Modules qui doivent être actifs (tous). */
  modules: string[];
  /** Événements du journal qui la déclenchent. */
  events?: EventType[];
  /** Horaire par défaut (Alex peut le changer). */
  schedule?: Schedule;
  /** Active à l'installation ? Les règles qui agissent hors de SYLAS sont coupées par défaut. */
  defaultEnabled: boolean;
  /** Agit hors de SYLAS (fournisseur de mail, Apple Calendar…), toujours sur une décision d'Alex. */
  outbound?: string;
  /** Appelle Claude (coût visible dans Réglages › IA). */
  ai?: Purpose;
};

export const BUILTIN_RULES: readonly BuiltinRule[] = [
  {
    id: "briefing-du-matin",
    name: "Briefing du matin",
    description:
      "Météo, agenda du jour, trois priorités, mails urgents, colis et applications : un texte court sur le cockpit et sur l'iPhone.",
    lot: 2,
    modules: ["assistant"],
    schedule: { kind: "daily", at: "06:30" },
    defaultEnabled: true,
    ai: "briefing",
  },
  {
    id: "revue-du-dimanche",
    name: "Revue du dimanche",
    description: "Bilan de la semaine (fait, en retard, mails en attente) et ce qui arrive la semaine suivante.",
    lot: 2,
    modules: ["assistant"],
    schedule: { kind: "weekly", weekday: 6, at: "18:00" },
    defaultEnabled: true,
    ai: "revue",
  },
  {
    id: "mail-vers-tache",
    name: "Mail → tâche",
    description: "Un mail « action requise » devient une tâche avec son échéance, dans le contexte du mail et liée à lui.",
    lot: 2,
    modules: ["mails", "taches"],
    events: ["mail.triaged"],
    defaultEnabled: true,
  },
  {
    id: "colis-et-retours",
    name: "Colis et retours",
    description:
      "Les mails de commande et d'expédition deviennent des colis suivis ; rappel deux jours avant la fin du délai de retour de 14 jours.",
    lot: 2,
    modules: ["mails"],
    events: ["mail.triaged"],
    schedule: { kind: "daily", at: "09:00" },
    defaultEnabled: true,
  },
  {
    id: "demandes-vers-tickets",
    name: "Demandes utilisateurs → tickets",
    description: "Le mail d'un utilisateur de Prêt, Volte ou Parasport Manager devient une demande dans le méga hub, liée au mail.",
    lot: 2,
    modules: ["mails", "mega-hub"],
    events: ["mail.triaged"],
    defaultEnabled: true,
  },
  {
    id: "ranger-les-newsletters",
    name: "Ranger les newsletters",
    description: "Les newsletters et notifications quittent la boîte de réception chez le fournisseur (archivées, jamais supprimées).",
    lot: 2,
    modules: ["mails"],
    events: ["mail.triaged"],
    defaultEnabled: false,
    outbound: "Archive les newsletters dans Gmail ou Outlook.",
  },
  {
    id: "digest-newsletters",
    name: "Newsletters en digest",
    description: "Le vendredi, les newsletters de la semaine résumées en un seul texte, avec les deux ou trois qui valent une lecture.",
    lot: 2,
    modules: ["mails"],
    schedule: { kind: "weekly", weekday: 4, at: "17:00" },
    defaultEnabled: true,
    ai: "digest",
  },
  {
    id: "en-attente-de-reponse",
    name: "En attente de réponse",
    description:
      "Un mail envoyé avec « Suivre la réponse » devient un suivi (une tâche en attente) ; sans réponse après le délai du projet (5 jours sinon), une relance est préparée, jamais envoyée seule ; le suivi se ferme quand tous ont répondu dans le fil, pas sur une réponse automatique.",
    lot: 2,
    modules: ["mails", "taches"],
    events: ["mail.sent", "mail.received"],
    schedule: { kind: "daily", at: "09:15" },
    defaultEnabled: true,
    ai: "brouillon",
  },
  {
    id: "tache-fermee-par-action",
    name: "Tâche fermée par l'action",
    description:
      "Une réponse envoyée au mail d'une tâche la passe à « fait » ; un créneau d'agenda passé pour une tâche encore ouverte : SYLAS demande si c'est fait.",
    lot: 2,
    modules: ["taches"],
    events: ["mail.sent"],
    schedule: { kind: "interval", minutes: 60 },
    defaultEnabled: true,
  },
  {
    id: "semaine-planifiee",
    name: "Semaine planifiée",
    description:
      "Le dimanche, des créneaux libres de la semaine sont proposés pour les tâches prioritaires ; en un clic, SYLAS les écrit dans Apple Calendar.",
    lot: 2,
    modules: ["agenda", "taches"],
    schedule: { kind: "weekly", weekday: 6, at: "17:00" },
    defaultEnabled: true,
    outbound: "Écrit dans Apple Calendar les créneaux qu'Alex valide.",
  },
  {
    id: "flow-a-remplir",
    name: "Périodes de flow à remplir",
    description:
      "Chaque matin, les périodes de flow d'aujourd'hui et de demain qui ont de la place reçoivent une proposition : des tâches du carnet qui y tiennent, les plus urgentes d'abord.",
    lot: 14,
    modules: ["agenda", "taches"],
    schedule: { kind: "daily", at: "06:45" },
    defaultEnabled: true,
  },
  {
    id: "tache-vers-creneau",
    name: "Tâche → créneau",
    description: "Une nouvelle tâche avec une durée estimée reçoit une proposition de créneau libre dans les sept jours.",
    lot: 2,
    modules: ["agenda", "taches"],
    events: ["item.created"],
    defaultEnabled: false,
    outbound: "Écrit le créneau dans Apple Calendar si Alex le valide.",
  },
  {
    id: "tri-des-captures",
    name: "Tri des captures",
    description:
      "Une note dictée à Siri ou partagée depuis l'iPhone est rangée par l'IA : titre net, contexte, échéance ; elle reste « à trier » si l'IA hésite.",
    lot: 2,
    modules: ["taches"],
    events: ["task.captured"],
    // Réveillée par chaque capture ; le passage périodique rattrape une capture manquée.
    schedule: { kind: "interval", minutes: 30 },
    defaultEnabled: true,
    ai: "captures",
  },
  {
    id: "point-hebdo-hub",
    name: "Point hebdo du méga hub",
    description: "Le lundi matin, l'état de chaque application (urgences, demandes, indicateurs) et des dépôts GitHub.",
    lot: 2,
    modules: ["mega-hub"],
    schedule: { kind: "weekly", weekday: 0, at: "07:30" },
    defaultEnabled: true,
    ai: "point-hebdo",
  },
  {
    id: "secrets-qui-expirent",
    name: "Secrets qui expirent",
    description: "Prévient 30 jours avant l'expiration du secret d'une application OAuth (Azure : 24 mois au plus).",
    lot: 2,
    modules: ["mails"],
    schedule: { kind: "daily", at: "08:00" },
    defaultEnabled: true,
  },
  {
    id: "preparation-evenements",
    name: "Événement → préparation et suivi",
    description: "Les modèles de tâches (Réglages › Tâches) s'appliquent aux événements des 14 prochains jours, une seule fois chacun.",
    lot: 1,
    modules: ["agenda", "taches"],
    schedule: { kind: "interval", minutes: 10 },
    defaultEnabled: true,
  },
  {
    id: "echeances-recurrentes",
    name: "Échéances récurrentes",
    description: "Les obligations datées (AG, UBO, assurances, licences…) créent leur tâche quelques semaines avant.",
    lot: 1,
    modules: ["taches"],
    schedule: { kind: "interval", minutes: 10 },
    defaultEnabled: true,
  },
  {
    id: "historique-des-echanges",
    name: "Historique des échanges",
    description:
      "Les mails reçus d'une personne, ceux qu'Alex lui envoie et les rendez-vous où elle est invitée s'ajoutent à sa fiche du CRM ; une nouvelle fiche reçoit tout son historique.",
    lot: 3,
    modules: ["crm"],
    schedule: { kind: "interval", minutes: 15 },
    defaultEnabled: true,
  },
  {
    id: "complement-des-fiches",
    name: "Complément des fiches",
    description:
      "Une fiche SYLAS sans fonction ou sans organisation se complète depuis la signature d'un mail que la personne a écrit ; tout est annulable sur la fiche. Une fiche iCloud n'est jamais modifiée seule : la proposition attend dans « À compléter ».",
    lot: 3,
    modules: ["crm", "mails"],
    schedule: { kind: "interval", minutes: 60 },
    defaultEnabled: true,
  },
  {
    id: "proximite-du-reseau",
    name: "Proximité du réseau",
    description:
      "Chaque nuit, la couronne suggérée de chaque personne de « Mon réseau » est retenue (zone de stabilité : une personne n'oscille pas entre deux couronnes). Une couronne choisie par Alex n'est jamais touchée, et aucun lien ni étiquette ne change.",
    lot: 3,
    modules: ["crm"],
    schedule: { kind: "daily", at: "03:40" },
    defaultEnabled: true,
  },
  {
    id: "preparation-rendez-vous",
    name: "Préparation de rendez-vous",
    description:
      "Une heure avant un rendez-vous avec une personne connue : une notification qui mène à sa préparation (échanges, engagements, tâches, documents).",
    lot: 3,
    modules: ["crm", "agenda"],
    schedule: { kind: "interval", minutes: 10 },
    defaultEnabled: true,
  },
  {
    id: "relances-crm",
    name: "Relances CRM",
    description:
      "Le matin, l'anniversaire d'une personne suivie, ou une personne « à suivre » sans nouvelles depuis le délai choisi : une notification, et sa fiche propose un message.",
    lot: 3,
    modules: ["crm"],
    schedule: { kind: "daily", at: "09:00" },
    defaultEnabled: true,
  },
  {
    id: "anniversaire-cadeau",
    name: "Anniversaire → cadeau",
    description:
      "Trois semaines avant l'anniversaire d'une personne importante ou qui a des idées cadeaux (ou selon le délai choisi sur sa fiche) : une tâche d'achat avec ses idées, sauf si le cadeau est déjà acheté.",
    lot: 3,
    modules: ["crm", "taches"],
    schedule: { kind: "daily", at: "08:30" },
    defaultEnabled: true,
  },
  {
    id: "rappels-de-prise",
    name: "Rappels de prise et stock",
    description:
      "À l'heure de chaque prise, une notification sans nom (« Prises de 8 h : 2 à prendre ») ; stock sous le seuil : une tâche « Racheter » et, pour un complément non discret, une ligne sur la liste de courses.",
    lot: 3,
    modules: ["sante"],
    schedule: { kind: "interval", minutes: 5 },
    defaultEnabled: true,
  },
  {
    id: "rappels-vaccins",
    name: "Rappels de vaccin",
    description: "Trente jours avant la date d'un rappel de vaccin : une tâche, sans le nom du vaccin.",
    lot: 3,
    modules: ["sante", "taches"],
    schedule: { kind: "daily", at: "08:10" },
    defaultEnabled: true,
  },
  {
    id: "documents-qui-expirent",
    name: "Documents qui expirent",
    description:
      "Passeport, carte d'identité, contrat, garantie : quand le délai de rappel d'un document arrive (30 jours avant par défaut), une tâche « Renouveler » avec la date d'expiration pour échéance.",
    lot: 3,
    modules: ["documents", "taches"],
    schedule: { kind: "daily", at: "08:20" },
    defaultEnabled: true,
  },
  {
    id: "consentements-bancaires",
    name: "Consentements bancaires",
    description:
      "Quatorze jours avant la fin de l'accès donné à une banque (Enable Banking, 90 jours au plus), et dès qu'Actual demande de relier un compte à nouveau : une tâche avec la marche à suivre.",
    lot: 4,
    modules: ["finances", "taches"],
    schedule: { kind: "daily", at: "08:30" },
    defaultEnabled: true,
  },
  {
    id: "revue-mensuelle-finances",
    name: "Revue mensuelle des finances",
    description:
      "Au début de chaque mois, une tâche de 20 minutes pour passer le mois écoulé en revue : à classer, classées par Claude, dépassements, abonnements, patrimoine.",
    lot: 4,
    modules: ["finances", "taches"],
    schedule: { kind: "daily", at: "08:40" },
    defaultEnabled: true,
  },
  {
    id: "rappels-fiscaux",
    name: "Rappels fiscaux",
    description:
      "Attestations fiscales en mars, déclaration d'impôt en mai (avec la date limite quand elle est connue), épargne-pension en décembre : une tâche chaque fois, dans Perso.",
    lot: 4,
    modules: ["finances", "taches"],
    schedule: { kind: "daily", at: "08:50" },
    defaultEnabled: true,
  },
  {
    id: "seance-enregistree",
    name: "Séance enregistrée seule",
    description:
      "Une séance arrive d'Apple Santé, d'une arrivée à la salle confirmée ou d'une saisie : records notés, médailles gagnées, objectifs mis à jour (notifiés quand ils sont atteints). La rotation avance d'elle-même.",
    lot: 5,
    modules: ["sport"],
    events: ["sport.workout_recorded"],
    defaultEnabled: true,
  },
  {
    id: "conseil-apres-seance",
    name: "Conseil réécrit après chaque séance",
    description:
      "Quand une séance récente arrive (montre, salle confirmée, saisie, fichier), le conseil sport par IA se réécrit seul, pour qu'il connaisse toujours ta dernière séance. Seulement si « Sport et forme » est coché pour un fournisseur dans Réglages › IA ; plusieurs séances reçues d'un coup ne font qu'une réécriture.",
    lot: 5,
    modules: ["sport"],
    events: ["sport.workout_recorded"],
    defaultEnabled: true,
    ai: "conseil-sport",
  },
  {
    id: "seance-adaptee",
    name: "Séance adaptée à la forme",
    description:
      "Après une nuit courte, une variabilité cardiaque en baisse ou un pouls au repos plus haut que d'habitude, un jour d'entraînement : la version allégée de la séance est proposée (une notification sans détail de santé).",
    lot: 5,
    modules: ["sport", "sante"],
    schedule: { kind: "daily", at: "09:00" },
    defaultEnabled: true,
  },
  {
    id: "entretien-du-materiel",
    name: "Entretien du matériel",
    description:
      "Quand un vélo ou une paire de chaussures atteint son intervalle de kilomètres (révision, chaîne, pneus…), une tâche de rappel ; la cocher remet le compteur à zéro.",
    lot: 5,
    modules: ["sport", "taches"],
    schedule: { kind: "daily", at: "08:05" },
    defaultEnabled: true,
  },
  {
    id: "courses-strava-a-garder",
    name: "Courses Strava à garder",
    description:
      "La veille du jour où une course vue chez Strava ne pourra plus être montrée (SYLAS n'a le droit de l'afficher que 7 jours), si elle n'est pas encore dans ton journal, une notification te rappelle d'exporter son fichier et de le déposer dans « Importer des courses ». Sans nom ni distance, et effacée au bout de 7 jours.",
    lot: 5,
    modules: ["sport"],
    schedule: { kind: "daily", at: "18:00" },
    defaultEnabled: true,
  },
  {
    id: "veille-legale-manquante",
    name: "Veille légale : contrôle de janvier manquant",
    description:
      "Les plafonds et repères qui viennent de la loi sont relus chaque janvier par ton agent (Claude ou un autre). Si aucun contrôle n'est noté, SYLAS te prévient à partir du 27 janvier, puis une seconde fois à partir du 10 février. SYLAS ne va rien chercher lui-même.",
    lot: 14,
    modules: ["taches"],
    schedule: { kind: "daily", at: "09:00" },
    defaultEnabled: true,
  },
  {
    id: "habitudes-automatiques",
    name: "Habitudes cochées seules",
    description:
      "Une habitude reliée à une règle (séance de sport, nuit assez longue, pas, pleine conscience) se coche seule quand la règle est remplie, aujourd'hui ou hier. Une habitude décochée à la main le reste.",
    lot: 5,
    modules: ["journal"],
    schedule: { kind: "daily", at: "22:00" },
    defaultEnabled: true,
  },
  {
    id: "journal-du-soir",
    name: "Journal du soir",
    description:
      "Le soir, SYLAS note la journée (rendez-vous, lieux, séances, tâches faites, habitudes) dans le journal ; si tu n'as encore rien écrit, une notification t'y invite.",
    lot: 5,
    modules: ["journal"],
    schedule: { kind: "daily", at: "21:30" },
    defaultEnabled: true,
  },
  {
    id: "reservation-rangee",
    name: "Réservation → tout se range",
    description:
      "Un mail de billet ou de réservation (ciné, concert, vol, hôtel) est lu par Claude Haiku, sans outil ; SYLAS te propose de tout ranger d'un clic : le billet, l'événement dans l'agenda, le voyage créé ou rejoint, le PDF dans Documents.",
    lot: 6,
    modules: ["hall-of-fame", "mails"],
    events: ["mail.triaged"],
    schedule: { kind: "interval", minutes: 10 },
    defaultEnabled: true,
    ai: "reservations",
  },
  {
    id: "trophees-automatiques",
    name: "Trophées automatiques",
    description:
      "Record battu, médaille (100e séance…), compétence maîtrisée, objectif atteint, nouveau pays, ligne de la bucket list cochée, palier de films vus sur Streameo (10, 25, 50…) : un trophée dans le Hall of Fame. Chaque matin, les visites des voyages commencés et les objectifs de l'année sont mis à jour.",
    lot: 6,
    modules: ["hall-of-fame"],
    events: [
      "sport.record_set",
      "sport.medal_earned",
      "sport.skill_progressed",
      "sport.goal_achieved",
      "travel.country_discovered",
      "hof.bucket_checked",
      "hof.goal_achieved",
      "media.playback_finished",
    ],
    schedule: { kind: "daily", at: "07:15" },
    defaultEnabled: true,
  },
  {
    id: "idee-du-mois",
    name: "Idée du mois",
    description:
      "Le 1er du mois, une ligne de ta bucket list choisie selon la saison et tes week-ends libres (Claude Haiku ; sans IA, SYLAS choisit seul).",
    lot: 6,
    modules: ["hall-of-fame"],
    schedule: { kind: "daily", at: "09:00" },
    defaultEnabled: true,
    ai: "idee-du-mois",
  },
  {
    id: "recap-annuel",
    name: "Récap annuel",
    description:
      "Le 31 décembre : ton année en chiffres (pays, voyages, concerts, séances, trophées) et le texte à graver sur le cadre hexagonal de l'année, proposé par Claude Sonnet.",
    lot: 6,
    modules: ["hall-of-fame"],
    schedule: { kind: "daily", at: "20:00" },
    defaultEnabled: true,
    ai: "recap",
  },
  {
    id: "carnet-de-voyage",
    name: "Carnet de voyage",
    description:
      "À la fin d'un voyage : photos d'Immich, lieux, billets et dépenses regroupés, pins ajoutés à la carte, et un brouillon du carnet rédigé par Claude Sonnet, que tu réécris à ta façon.",
    lot: 6,
    modules: ["voyages"],
    schedule: { kind: "daily", at: "10:00" },
    defaultEnabled: true,
    ai: "carnet",
  },
  {
    id: "compte-rendu-reunion",
    name: "Compte rendu de réunion",
    description:
      "Un mémo vocal dicté après une réunion (Raccourci « Mémo pour SYLAS », transcrit sur l'iPhone) devient une note rattachée à la réunion ; Claude Sonnet en rédige le compte rendu et les décisions, et te propose les tâches à valider dans l'Assistant.",
    lot: 7,
    modules: ["notes"],
    events: ["note.memo_received"],
    schedule: { kind: "interval", minutes: 5 },
    defaultEnabled: true,
    ai: "compte-rendu",
  },
  {
    id: "annonces-terrain",
    name: "Annonces de terrain",
    description:
      "Les alertes mail des sites immobiliers suivis (Homestead › Terrains) sont lues par Claude Haiku, sans outil : chaque annonce est rangée, sans doublon, et notée sur tes critères (prix, surface, puis isolement, accès et climat quand tu les as notés).",
    lot: 7,
    modules: ["homestead", "mails"],
    events: ["mail.triaged"],
    schedule: { kind: "interval", minutes: 15 },
    defaultEnabled: true,
    ai: "terrains",
  },
  {
    id: "calendrier-potager",
    name: "Calendrier potager",
    description:
      "Au début du mois, une tâche par geste (semer, planter, récolter) avec les plantes concernées, d'après leurs mois dans Homestead › Potager.",
    lot: 7,
    modules: ["homestead"],
    schedule: { kind: "daily", at: "08:20" },
    defaultEnabled: true,
  },
  // Lot 8 · Inventaire (ADR 0034) : rien ne part chez Claude.
  {
    id: "fin-de-garantie",
    name: "Fin de garantie",
    description:
      "Un objet dont la garantie finit dans moins de 30 jours donne une tâche « Vérifier … avant la fin de garantie », une semaine avant la date, une seule fois.",
    lot: 8,
    modules: ["inventaire"],
    schedule: { kind: "daily", at: "08:25" },
    defaultEnabled: true,
  },
  {
    id: "point-de-fin-de-journee",
    name: "Point de fin de journée",
    description:
      "À l'heure choisie, s'il reste des tâches prévues aujourd'hui : une notification, sans titre de tâche. La page Aujourd'hui demande alors pour chacune si elle est faite, ou à quel jour la reporter. Rien n'est reporté tout seul.",
    lot: 20,
    modules: ["taches"],
    schedule: { kind: "daily", at: "18:30" },
    defaultEnabled: true,
  },
  {
    id: "prets-en-retard",
    name: "Prêts en retard",
    description:
      "Un livre ou un objet prêté (ou emprunté) dont la date de retour est passée : une notification, une fois. La tâche de rappel existe depuis le prêt.",
    lot: 8,
    modules: ["inventaire"],
    schedule: { kind: "daily", at: "18:05" },
    defaultEnabled: true,
  },
  {
    id: "atlas-depot-recu",
    name: "Export déposé par le Mac",
    description:
      "Le Mac a déposé un export Pin Traveler du dossier surveillé : une notification, sans contenu. Rien n'est importé tant que tu ne l'as pas relu dans Voyages › Sources et imports.",
    lot: 6,
    modules: ["voyages"],
    events: ["travel.import_deposited"],
    defaultEnabled: true,
  },
  {
    id: "atlas-avant-depart",
    name: "Avant un départ",
    description:
      "Dans la semaine qui précède un voyage : si des personnes de ton carnet vivent dans un pays de ce voyage, SYLAS te le dit une fois, avec leur nombre et un lien vers Voyages › Réseau. Aucun message n'est envoyé à personne.",
    lot: 6,
    modules: ["voyages", "crm"],
    schedule: { kind: "daily", at: "08:15" },
    defaultEnabled: true,
  },
  {
    id: "atlas-apres-retour",
    name: "Après un retour",
    description:
      "Dans la semaine qui suit un voyage, si tu importes tes lieux depuis Pin Traveler : un rappel, une fois, d'exporter pour mettre ta carte à jour. SYLAS ne se connecte pas à Pin Traveler.",
    lot: 6,
    modules: ["voyages"],
    schedule: { kind: "daily", at: "09:10" },
    defaultEnabled: true,
  },
  {
    id: "atlas-a-relire",
    name: "Atlas à relire",
    description:
      "Le dimanche, une fois par mois au plus : le nombre de lieux « à confirmer » et d'exports du Mac qui attendent depuis plus de trois jours.",
    lot: 6,
    modules: ["voyages"],
    schedule: { kind: "weekly", weekday: 6, at: "10:30" },
    defaultEnabled: true,
  },
  {
    id: "soiree-streameo",
    name: "Soirée Streameo",
    description:
      "Un film ou un épisode lancé sur Streameo le soir (17 h à 5 h) pose la scène choisie dans Home Assistant (lumières tamisées) ; à la fin du film, la scène de fin si tu en as choisi une. Le film fini rejoint l'historique et compte pour les trophées.",
    lot: 9,
    modules: ["maison-streameo"],
    events: ["media.playback_started", "media.playback_finished"],
    schedule: { kind: "interval", minutes: 60 },
    defaultEnabled: true,
    outbound: "Home Assistant (scène choisie dans Réglages › Maison)",
  },
  {
    id: "mode-absence",
    name: "Mode absence",
    description:
      "Un voyage qui part dans les 3 jours : SYLAS te PROPOSE la scène d'absence au départ, celle du retour le dernier jour et la réponse automatique des boîtes choisies, programmée sur les dates du voyage. Rien ne se fait sans ta validation.",
    lot: 9,
    modules: ["maison-streameo", "voyages"],
    events: ["home.away_planned"],
    schedule: { kind: "daily", at: "07:30" },
    defaultEnabled: true,
    outbound: "Home Assistant et boîtes mail (après validation de la proposition)",
  },
  // Lot 10 · Plan 3D du Homestead (ADR 0037) : rien ne part chez Claude.
  {
    id: "entretien-homestead",
    name: "Entretien du Homestead",
    description:
      "Les règles d'entretien posées sur le plan 3D : chaque matin, celles au calendrier qui sont dues deviennent une tâche ; à chaque relecture de Home Assistant, une mesure qui sort de ses limites (pH de la piscine, niveau de la citerne…) crée une tâche, te prévient ou fait le geste choisi, une seule fois tant qu'elle n'est pas revenue dans les limites.",
    lot: 10,
    modules: ["homestead"],
    events: ["home.synced"],
    schedule: { kind: "daily", at: "07:40" },
    defaultEnabled: true,
    outbound: "Home Assistant (seulement pour les gestes choisis dans une règle)",
  },
  // Lot 11 · Trouvailles du Homestead (ADR 0038).
  {
    id: "trouvailles-homestead",
    name: "Trouvailles du Homestead",
    description:
      "Une trouvaille ajoutée (champ unique, partage ou dictée de l'iPhone) : le NAS lit le titre et l'image de son lien, puis Claude Haiku, sans outil, propose sa sorte, son thème et son espace. Tu valides dans Homestead › Trouvailles. Les liens importés de Notion reçoivent aussi leur image.",
    lot: 11,
    modules: ["homestead"],
    events: ["homestead.find_captured", "import.notion_finds_completed"],
    schedule: { kind: "interval", minutes: 10 },
    defaultEnabled: true,
    ai: "trouvailles",
    outbound: "Les sites des liens partagés (lecture de leur titre et de leur image)",
  },
  {
    id: "genres-livres",
    name: "Genre des livres",
    description:
      "Un livre sans genre : SYLAS lit ses sujets dans Open Library (par l'ISBN seul) ; si c'est flou, Claude Haiku, sans outil, propose un genre d'après le titre et l'auteur. Tu valides dans Inventaire › Bibliothèque ; le pré-tri range ensuite par genre.",
    lot: 12,
    modules: ["inventaire"],
    events: ["inventory.book_added", "import.notion_inventory_completed"],
    schedule: { kind: "interval", minutes: 15 },
    defaultEnabled: true,
    ai: "genres",
    outbound: "Open Library (l'ISBN seul, pour les sujets du livre)",
  },
  {
    id: "casquettes-perso",
    name: "Rendez-vous perso rangés par cercle",
    description:
      "Un rendez-vous « Perso » avec une personne du carnet étiquetée partenaire, famille ou ami (invitée, ou nommée dans le titre) passe dans Couple, Famille ou Amis. Une seule fois par rendez-vous : si tu le remets dans Perso, il y reste.",
    lot: 19,
    modules: ["agenda", "crm"],
    schedule: { kind: "interval", minutes: 30 },
    defaultEnabled: true,
  },
];

export function findBuiltinRule(id: string): BuiltinRule | undefined {
  return BUILTIN_RULES.find((r) => r.id === id);
}

/**
 * Automatisations qui ne passent pas par le moteur, montrées pour que le
 * centre soit complet : elles ont leur propre interrupteur ailleurs.
 */
export const OTHER_AUTOMATIONS = [
  {
    name: "Santé du système",
    description:
      "Connecteur en panne, sauvegarde ratée, disque presque plein : alerte immédiate. Toujours active (elle doit marcher même si le moteur est en panne).",
    href: "/connecteurs",
  },
  {
    name: "Tri des mails",
    description: "Chaque mail reçu est classé, résumé et daté par l'IA (ou par des règles simples pour les envois de masse).",
    href: "/reglages/ia",
  },
  {
    name: "Classement des transactions",
    description:
      "Les transactions qu'Actual n'a pas classées passent par Claude : il applique seul quand il est sûr (90 % et 500 € au plus, réglables), sinon il propose.",
    href: "/reglages/finances",
  },
  {
    name: "Synchronisations",
    description:
      "Apple Calendar, mails, applications du méga hub, GitHub, budgets d'Actual : chaque connecteur a son interrupteur et son horaire.",
    href: "/connecteurs",
  },
] as const;
