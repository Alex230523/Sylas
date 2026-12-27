import Link from "@/components/link";
import { requireOwnerPage } from "@/server/session";

export const metadata = { title: "Réglages" };

const SECTIONS = [
  {
    href: "/reglages/systeme",
    title: "Système",
    text: "Santé des services, journal d'événements, contextes, feuille de route et connecteurs.",
  },
  {
    href: "/reglages/apparence",
    title: "Apparence",
    text: "Thème clair, sombre ou système, fond intégré ou image à toi, transparence des panneaux.",
  },
  { href: "/reglages/securite", title: "Sécurité", text: "Passkeys, second facteur TOTP, codes de récupération, sessions, mot de passe." },
  { href: "/reglages/proches", title: "Proches", text: "Inviter cinq proches au plus, choisir les espaces partagés, retirer un accès." },
  {
    href: "/reglages/agents",
    title: "Agents",
    text: "Claude Desktop et Claude Code : jetons, modules ouverts, règles par action, journal, arrêt général.",
  },
  {
    href: "/reglages/notifications",
    title: "Notifications",
    text: "Recevoir les alertes de SYLAS sur cet appareil (iPhone installé en PWA).",
  },
  { href: "/reglages/contextes", title: "Contextes", text: "Perso, Tigerstorm, Parasport Manager, Prêt, Volte, Homestead, Santé…" },
  { href: "/reglages/modules", title: "Modules", text: "Les 20 modules du plan directeur, leur lot et leur interrupteur." },
  { href: "/reglages/agenda", title: "Agenda", text: "Apple Calendar (deux sens), Parasport Manager, contexte et calendrier par défaut." },
  { href: "/reglages/taches", title: "Tâches", text: "Catégories, modèles de préparation et de suivi, échéances récurrentes." },
  {
    href: "/reglages/raccourcis",
    title: "Raccourcis iOS",
    text: "« Dis Siri, note dans SYLAS… » et « Dis Siri, SYLAS » : jetons et mode d'emploi.",
  },
  {
    href: "/reglages/mails",
    title: "Mails",
    text: "Applications Google et Microsoft, boîtes branchées (Gmail, Workspace de Prêt, Outlook).",
  },
  { href: "/reglages/messages", title: "Messages", text: "Brancher Slack et consulter son état de synchronisation." },
  { href: "/reglages/ia", title: "IA", text: "Clé Claude, dépense par usage, derniers appels, lieu de la météo." },
  {
    href: "/reglages/budget",
    title: "Budget",
    text: "Plafond mensuel en euros (serveur, stockage, IA), coûts fixes, prix des modèles.",
  },
  { href: "/reglages/hub", title: "Applications", text: "Applications branchées par le contrat SYLAS, GitHub en lecture seule." },
  { href: "/reglages/contacts", title: "Contacts", text: "Contacts iCloud dans les deux sens, carnets, envois vers l'iPhone." },
  { href: "/reglages/documents", title: "Documents", text: "Paperless-ngx (factures, contrats, garanties) et coffre chiffré." },
  {
    href: "/reglages/finances",
    title: "Finances",
    text: "Actual Budget (un budget par entité), accès bancaires, classement des transactions par Claude.",
  },
  {
    href: "/reglages/sport",
    title: "Sport",
    text: "Apple Santé (Health Auto Export), arrivée à la salle par un Raccourci, Strava affiché.",
  },
  {
    href: "/reglages/photos",
    title: "Photos et carte",
    text: "Immich (photos des voyages, sur le NAS) et la carte du monde hors ligne.",
  },
  {
    href: "/reglages/carte",
    title: "Fond de carte",
    text: "Installation guidée de la carte hors ligne : ce que SYLAS trouve dans le dossier, ce qui manque, quoi faire.",
  },
  {
    href: "/reglages/notes",
    title: "Notes",
    text: "Recherche par le sens (service local d'empreintes) et Raccourci « Mémo pour SYLAS ».",
  },
  {
    href: "/reglages/maison",
    title: "Maison",
    text: "Home Assistant (sur le NAS), scènes de la soirée Streameo et du mode absence, réponse automatique des voyages.",
  },
  {
    href: "/reglages/streameo",
    title: "Streameo",
    text: "Adresse de Streameo et contrat : ce que Streameo envoie à SYLAS, avec quel jeton.",
  },
  {
    href: "/reglages/imports",
    title: "Exports de tes services",
    text: "Netflix, Amazon, Uber et Bolt : ce que tu as vu, commandé et les villes de tes trajets, tiré de la copie de tes données (RGPD).",
  },
  {
    href: "/reglages/journaux",
    title: "Journaux de SYLAS",
    text: "Journal d'événements et journal d'audit : ce qui s'est passé, qui a fait quoi.",
  },
] as const;

export default async function SettingsPage() {
  await requireOwnerPage();
  return (
    <div className="stack">
      <h1 className="page-title">Réglages</h1>
      <div className="g">
        {SECTIONS.map((s) => (
          <Link key={s.href} href={s.href} className="panel s6" style={{ color: "inherit" }}>
            <h2 className="lbl">
              <span>{s.title}</span>
              <b>→</b>
            </h2>
            <p className="soft">{s.text}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
