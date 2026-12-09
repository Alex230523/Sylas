# 2026-12-09 — K — Menu en six sections, onglets des modules

Demande d'Alex : « il y a beaucoup d'onglets, c'est compliqué de s'y retrouver », et la partie Plan du Homestead en menu déroulant avec ses sous-parties.

## Ce qui a changé

- **Menu** : vingt-deux entrées sur une ligne deviennent le cockpit et six sections qui s'ouvrent en menu déroulant :
  - Organisation : Tâches, Agenda, Mails, Contacts, Notes, Courses ;
  - Santé et forme : Santé, Sport, Journal ;
  - Argent et papiers : Finances, Documents ;
  - Maison : Chez moi, Inventaire, Homestead ;
  - Souvenirs et loisirs : Voyages, Hall of Fame, Streameo ;
  - SYLAS : Assistant, Méga hub, Automatisations, Connecteurs, Réglages.
    Chaque module y montre ses pages. Le menu se ferme au choix d'une page, sur Échap (le focus revient au bouton) ou en cliquant ailleurs ; la section de la page courante est marquée.
- **Onglets** : sous le menu, les onglets du module courant, posés par la mise en page. Les modules qui n'en avaient pas en ont (Tâches, Mails, Contacts, Santé, Finances, Assistant). Les huit composants d'onglets des pages sont retirés : une seule liste, `src/components/shell/sitemap.ts`.
- **Plan du Homestead** : dans le menu, Plan 3D a ses sous-parties (Plan, Eau, Électricité, Chaleur, Déchets), qui ouvrent l'atelier sur la bonne vue (`/homestead/plan?vue=…`) ; l'adresse suit la vue choisie.
- Sur téléphone, la barre défile sur une ligne et le menu s'ouvre en dessous, dans la page.
- **Liens en double retirés** (contrôle de l'affichage, même jour) : les liens d'en-tête qui menaient à une page déjà dans les onglets du module (« Projets → » des Tâches, « Transactions → » et « Revue du mois → » des Finances, « Organisations → » des Contacts, « Digest des newsletters → » des Mails, « Briefings et revues → » et « ← Assistant » de l'Assistant). Les liens dans les blocs (« Toutes les séances », « Tous les prêts »…) restent.

## Tests

- Unitaires (`sitemap.test.ts`) : chaque page du menu existe, pas de doublon, le module et l'onglet d'une fiche (`/taches/projets/…`, `/inventaire/bibliotheque/meuble/…`), les vues du plan.
- Bout en bout (`socle.spec.ts`) : ouvrir une section, Échap, aller à une page, onglets du module, ouvrir le plan sur l'électricité ; axe passe menu ouvert. Toute la suite passe (81 tests), dont la page sans débordement sur téléphone.
