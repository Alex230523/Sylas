"use client";

import { forgetOfflineCopy } from "@/components/offline/sync";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { authClient } from "../auth/auth-client";

/**
 * Palette de commandes et recherche globale (⌘K / Ctrl+K).
 *
 * - commandes : aller vers une page, se déconnecter… (filtrées par la saisie) ;
 * - éléments : recherche plein texte + approximative sur tout SYLAS
 *   (GET /api/search, src/lib/search/search.ts), après 150 ms sans frappe.
 * Clavier : ↑ ↓ pour choisir, Entrée pour ouvrir, Échap pour fermer.
 * Accessibilité : motif « combobox + listbox » de l'ARIA APG.
 */
type Command = { id: string; label: string; hint: string; href?: string };
type Result = { id: string; kind: string; kindLabel: string; title: string; contextLabel: string | null };
type Option = { type: "command"; command: Command } | { type: "result"; result: Result };

const COMMANDS: readonly Command[] = [
  { id: "cockpit", label: "Cockpit", hint: "Page", href: "/" },
  { id: "taches", label: "Tâches d'aujourd'hui", hint: "Page", href: "/taches" },
  { id: "a-trier", label: "Tâches à trier", hint: "Page", href: "/taches?vue=a-trier" },
  { id: "projets", label: "Projets de tâches", hint: "Page", href: "/taches/projets" },
  { id: "agenda", label: "Agenda de la semaine", hint: "Page", href: "/agenda" },
  { id: "mails", label: "Mails à traiter", hint: "Page", href: "/mails" },
  { id: "newsletters", label: "Newsletters et digest", hint: "Page", href: "/mails/digest" },
  { id: "contacts", label: "Contacts (CRM)", hint: "Page", href: "/contacts" },
  { id: "a-relancer", label: "Contacts à relancer", hint: "Page", href: "/contacts?vue=a-relancer" },
  { id: "anniversaires", label: "Anniversaires à venir", hint: "Page", href: "/contacts?vue=anniversaires" },
  { id: "organisations", label: "Organisations", hint: "Page", href: "/contacts/organisations" },
  { id: "sante", label: "Santé : fiche, vaccins, tableau de bord", hint: "Page", href: "/sante" },
  { id: "dossier-medical", label: "Dossier médical : consultations, prises de sang, traitements", hint: "Page", href: "/sante/dossier" },
  { id: "genome", label: "Génome : fichier brut et marqueurs suivis", hint: "Page", href: "/sante/genome" },
  { id: "prises", label: "Prises du jour", hint: "Page", href: "/sante/prises" },
  { id: "courses", label: "Liste de courses", hint: "Page", href: "/courses" },
  { id: "documents", label: "Documents", hint: "Page", href: "/documents" },
  // Retiré du menu à l'étape 02 du plan unique : il vit sous Documents, et reste ici.
  { id: "deposer", label: "Déposer un texte ou un document (Claude lit, SYLAS propose)", hint: "Page", href: "/deposer" },
  { id: "finances", label: "Finances : patrimoine, à classer", hint: "Page", href: "/finances" },
  { id: "transactions", label: "Transactions à classer", hint: "Page", href: "/finances/transactions?vue=a-classer" },
  { id: "revue-finances", label: "Revue des finances du mois", hint: "Page", href: "/finances/revue" },
  { id: "sport", label: "Sport : séance du jour", hint: "Page", href: "/sport" },
  { id: "seances", label: "Séances de sport", hint: "Page", href: "/sport/seances" },
  { id: "plan-sport", label: "Plan d'entraînement : rotation, calisthenics", hint: "Page", href: "/sport/plan" },
  { id: "conseils-sport", label: "Semaine d'entraînement proposée (conseils)", hint: "Page", href: "/sport/plan#proposition" },
  { id: "progres", label: "Progrès : objectifs, records, médailles", hint: "Page", href: "/sport/progres" },
  { id: "materiel", label: "Matériel : vélo, chaussures, entretien", hint: "Page", href: "/sport/materiel" },
  { id: "mesures", label: "Santé : mesures (sommeil, cardio, poids)", hint: "Page", href: "/sante/mesures" },
  { id: "journal", label: "Journal du jour", hint: "Page", href: "/journal" },
  { id: "habitudes", label: "Habitudes", hint: "Page", href: "/journal/habitudes" },
  { id: "voyages", label: "Vacances et voyages : à venir, idées, passés", hint: "Page", href: "/voyages" },
  { id: "carte", label: "Carte du monde : lieux visités", hint: "Page", href: "/voyages/carte" },
  { id: "lieux", label: "Lieux des voyages", hint: "Page", href: "/voyages/lieux" },
  { id: "hall-of-fame", label: "Hall of Fame : trophées", hint: "Page", href: "/hall-of-fame" },
  { id: "billets", label: "Billets : concerts, ciné, vols, hôtels", hint: "Page", href: "/hall-of-fame/billets" },
  { id: "objectifs-annee", label: "Objectifs de l'année", hint: "Page", href: "/hall-of-fame/objectifs" },
  { id: "bucket-list", label: "Bucket list et idée du mois", hint: "Page", href: "/hall-of-fame/bucket-list" },
  { id: "frise", label: "Frise de vie", hint: "Page", href: "/hall-of-fame/frise" },
  { id: "recap", label: "Récap de l'année et cadre", hint: "Page", href: "/hall-of-fame/recap" },
  { id: "notes", label: "Notes : chercher, nouvelle note", hint: "Page", href: "/notes" },
  { id: "modeles-notes", label: "Modèles de notes", hint: "Page", href: "/notes/modeles" },
  { id: "citations", label: "Citations et citation du jour", hint: "Page", href: "/notes/citations" },
  { id: "homestead", label: "Homestead : espaces, systèmes, budget", hint: "Page", href: "/homestead" },
  { id: "plan-homestead", label: "Plan 3D du Homestead", hint: "Page", href: "/homestead/plan" },
  { id: "trouvailles", label: "Trouvailles du Homestead : équipements, idées, liens", hint: "Page", href: "/homestead/trouvailles" },
  { id: "ajouter-trouvaille", label: "Ajouter une trouvaille au Homestead", hint: "Action", href: "/homestead/trouvailles#ajouter" },
  { id: "potager", label: "Calendrier potager", hint: "Page", href: "/homestead/potager" },
  { id: "terrains", label: "Terrains : annonces et critères", hint: "Page", href: "/homestead/terrains" },
  { id: "dossier-homestead", label: "Dossier de transmission du Homestead", hint: "Page", href: "/homestead/dossier" },
  { id: "inventaire", label: "Inventaire : vue d'ensemble", hint: "Page", href: "/inventaire" },
  { id: "livres", label: "Livres : scanner, bibliothèque", hint: "Page", href: "/inventaire/bibliotheque" },
  {
    id: "bibliotheque",
    label: "Bibliothèque : où est chaque livre et objet (meubles, étagères)",
    hint: "Page",
    href: "/inventaire/bibliotheque",
  },
  { id: "demenagement", label: "Déménagement : cartons vers le Homestead", hint: "Page", href: "/inventaire/demenagement" },
  { id: "graphe-notes", label: "Graphe des notes : les notes reliées par leurs liens", hint: "Page", href: "/notes/graphe" },
  { id: "plan-chez-moi", label: "Plan 3D de chez moi : pièces et meubles", hint: "Page", href: "/maison/plan" },
  { id: "objets", label: "Objets : valeur, garanties", hint: "Page", href: "/inventaire/objets" },
  { id: "wishlist", label: "Wishlist", hint: "Page", href: "/inventaire/wishlist" },
  { id: "prets", label: "Prêts de livres et d'objets", hint: "Page", href: "/inventaire/prets" },
  { id: "assurance", label: "Inventaire pour l'assurance (PDF)", hint: "Page", href: "/inventaire/assurance" },
  { id: "maison", label: "Maison : appareils, scènes, mode absence", hint: "Page", href: "/maison" },
  { id: "streameo", label: "Streameo : reprendre, historique", hint: "Page", href: "/streameo" },
  { id: "reglages-maison", label: "Réglages de la maison (Home Assistant)", hint: "Réglages", href: "/reglages/maison" },
  { id: "reglages-streameo", label: "Réglages de Streameo", hint: "Réglages", href: "/reglages/streameo" },
  { id: "recherche", label: "Rechercher partout : mails, messages, contacts, documents", hint: "Page", href: "/recherche" },
  { id: "messages-enregistres", label: "Messages enregistrés", hint: "Page", href: "/messages/enregistres" },
  { id: "engagements", label: "Promesses et changements de programme", hint: "Page", href: "/engagements" },
  { id: "fichiers", label: "Chercher un fichier : mails, messages, documents", hint: "Page", href: "/recherche/fichiers" },
  { id: "assistant", label: "Parler à SYLAS (assistant)", hint: "Page", href: "/assistant" },
  { id: "propositions", label: "Propositions à valider", hint: "Page", href: "/assistant#propositions" },
  { id: "textes", label: "Briefings et revues", hint: "Page", href: "/assistant/textes" },
  { id: "hub", label: "Projets : cartes, tâches et demandes des applications", hint: "Page", href: "/hub" },
  { id: "automatisations", label: "Centre d'automatisations", hint: "Page", href: "/automatisations" },
  { id: "connecteurs", label: "Centre des connecteurs", hint: "Page", href: "/connecteurs" },
  { id: "evenements", label: "Journal d'événements", hint: "Réglages", href: "/reglages/journaux" },
  { id: "audit", label: "Journal d'audit", hint: "Réglages", href: "/reglages/journaux?vue=audit" },
  { id: "securite", label: "Sécurité : passkeys, TOTP, sessions", hint: "Réglages", href: "/reglages/securite" },
  { id: "contextes", label: "Contextes", hint: "Réglages", href: "/reglages/contextes" },
  { id: "modules", label: "Modules et feuille de route", hint: "Réglages", href: "/reglages/modules" },
  { id: "push", label: "Notifications sur cet appareil", hint: "Réglages", href: "/reglages/notifications" },
  { id: "reglages-agenda", label: "Agenda : Apple Calendar, Parasport Manager", hint: "Réglages", href: "/reglages/agenda" },
  { id: "reglages-taches", label: "Tâches : catégories, modèles, échéances", hint: "Réglages", href: "/reglages/taches" },
  { id: "raccourcis", label: "Raccourcis iOS (Siri)", hint: "Réglages", href: "/reglages/raccourcis" },
  { id: "reglages-mails", label: "Mails : boîtes et applications OAuth", hint: "Réglages", href: "/reglages/mails" },
  { id: "reglages-ia", label: "IA : clé Claude, plafond, météo", hint: "Réglages", href: "/reglages/ia" },
  { id: "reglages-hub", label: "Applications des projets et GitHub", hint: "Réglages", href: "/reglages/hub" },
  { id: "reglages-contacts", label: "Contacts : iCloud, carnets, envois", hint: "Réglages", href: "/reglages/contacts" },
  { id: "reglages-documents", label: "Documents : Paperless-ngx", hint: "Réglages", href: "/reglages/documents" },
  { id: "reglages-finances", label: "Finances : Actual Budget, banques, Claude", hint: "Réglages", href: "/reglages/finances" },
  { id: "reglages-sport", label: "Sport : Apple Santé, arrivée à la salle, Strava", hint: "Réglages", href: "/reglages/sport" },
  { id: "logout", label: "Se déconnecter", hint: "Compte" },
];

const fold = (text: string) =>
  text
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "");

export function CommandPalette() {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Result[]>([]);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const listId = useId();

  const searching = open && query.trim().length >= 2;
  const shownResults = searching ? results : [];
  const visibleCommands = COMMANDS.filter((c) => !fold(query) || fold(c.label).includes(fold(query)));
  // Recherche universelle (12.3) : la saisie peut toujours devenir une question, après les commandes qui y répondent.
  const ask: Command[] = searching
    ? [
        {
          id: "question",
          label: `Poser la question : « ${query.trim().slice(0, 80)} »`,
          hint: "Recherche",
          href: `/recherche?q=${encodeURIComponent(query.trim())}`,
        },
      ]
    : [];
  // Entrée ouvre toujours d'abord une commande ou un élément trouvés : la question vient en dernier.
  const options: Option[] = [
    ...visibleCommands.map((command) => ({ type: "command" as const, command })),
    ...shownResults.map((result) => ({ type: "result" as const, result })),
    ...ask.map((command) => ({ type: "command" as const, command })),
  ];

  const close = () => {
    setOpen(false);
    setQuery("");
    setResults([]);
    setActive(0);
    triggerRef.current?.focus();
  };

  const activate = (option: Option | undefined) => {
    if (!option) return;
    close();
    if (option.type === "result") return router.push(`/elements/${option.result.id}`);
    if (option.command.href) return router.push(option.command.href);
    if (option.command.id === "logout")
      void forgetOfflineCopy()
        .then(() => authClient.signOut())
        .then(() => router.replace("/connexion"));
  };

  // Raccourci global ⌘K / Ctrl+K.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // Recherche des éléments, avec un léger délai pour ne pas interroger à chaque touche.
  useEffect(() => {
    if (!searching) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setLoading(true);
      fetch(`/api/search?q=${encodeURIComponent(query.trim())}`, { signal: controller.signal, cache: "no-store" })
        .then((r) => (r.ok ? r.json() : { results: [] }))
        .then((data: { results: Result[] }) => setResults(data.results))
        .catch(() => {})
        .finally(() => setLoading(false));
    }, 150);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, searching]);

  const onInputKey = (event: React.KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      close();
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      setActive((i) => Math.min(i + 1, Math.max(options.length - 1, 0)));
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (event.key === "Enter") {
      event.preventDefault();
      activate(options[active]);
    }
  };

  const optionId = (index: number) => `${listId}-${index}`;

  return (
    <>
      <button ref={triggerRef} type="button" className="search-trigger" onClick={() => setOpen(true)} aria-haspopup="dialog">
        <span>Demande à SYLAS…</span>
        <span className="chip" aria-hidden="true">
          ⌘K
        </span>
      </button>
      {open &&
        // Dans la page, pas dans le menu (01/01/2027) : le menu défile, s'arrondit et devient flou selon l'écran,
        // et une fenêtre « fixe » dessinée dedans peut y rester enfermée. Ici, rien ne la découpe ni ne la décale.
        createPortal(
          <div
            className="palette-backdrop"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) close();
            }}
          >
            <div className="panel palette" role="dialog" aria-modal="true" aria-label="Recherche et commandes">
              <label htmlFor={`${listId}-input`} className="sr">
                Rechercher dans SYLAS ou lancer une commande
              </label>
              <input
                id={`${listId}-input`}
                ref={inputRef}
                className="input"
                role="combobox"
                aria-expanded="true"
                aria-controls={listId}
                aria-activedescendant={options.length ? optionId(Math.min(active, options.length - 1)) : undefined}
                aria-autocomplete="list"
                placeholder="Rechercher un élément, une page, une commande…"
                value={query}
                onChange={(event) => {
                  setQuery(event.target.value);
                  setActive(0);
                }}
                onKeyDown={onInputKey}
                autoComplete="off"
                spellCheck={false}
              />
              <ul id={listId} role="listbox" aria-label="Résultats">
                {options.map((option, index) => {
                  const group = (o: Option) => (o.type === "result" ? "Éléments" : o.command.id === "question" ? "Recherche" : "Commandes");
                  const firstOfGroup = index === 0 || group(options[index - 1]!) !== group(option);
                  const header = firstOfGroup ? (
                    <li key={`g-${group(option)}`} className="group" role="presentation">
                      {group(option)}
                    </li>
                  ) : null;
                  const item =
                    option.type === "command" ? (
                      <li
                        key={`c-${option.command.id}`}
                        id={optionId(index)}
                        role="option"
                        aria-selected={active === index}
                        onMouseEnter={() => setActive(index)}
                        onClick={() => activate(option)}
                      >
                        <span>{option.command.label}</span>
                        <span className="chip">{option.command.hint}</span>
                      </li>
                    ) : (
                      <li
                        key={`r-${option.result.id}`}
                        id={optionId(index)}
                        role="option"
                        aria-selected={active === index}
                        onMouseEnter={() => setActive(index)}
                        onClick={() => activate(option)}
                      >
                        <span>{option.result.title}</span>
                        <span className="cluster">
                          {option.result.contextLabel && <span className="chip">{option.result.contextLabel}</span>}
                          <span className="chip">{option.result.kindLabel}</span>
                        </span>
                      </li>
                    );
                  return header ? [header, item] : item;
                })}
                {searching && !loading && shownResults.length === 0 && (
                  <li className="group" role="presentation">
                    Aucun élément ne correspond
                  </li>
                )}
              </ul>
              <p className="sr" aria-live="polite">
                {loading ? "Recherche en cours" : `${options.length} résultat${options.length > 1 ? "s" : ""}`}
              </p>
            </div>
          </div>,
          document.body,
        )}
    </>
  );
}
