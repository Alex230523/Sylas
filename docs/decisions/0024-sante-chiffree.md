# 0024 — Santé : tout chiffré, rien en clair hors de la zone santé, rien chez Claude

- **Date** : 2026-12-03
- **Statut** : Acceptée ; durée de la connexion récente portée à 30 minutes par [0053](0053-connexion-recente-30-minutes.md) — amendée le 30/12/2026 par l'[ADR 0079](0079-conseil-sport-par-ia.md) : une catégorie « Sport et forme », éteinte par défaut, qu'Alex peut ouvrir à un fournisseur pour le seul conseil sport
- **Lot** : 03

## Contexte

Le module Santé du lot 3 garde les compléments et médicaments d'Alex, leurs prises, ses problèmes de santé, ses soignants, ses rendez-vous médicaux et ses vaccins. Ce sont les données les plus sensibles de SYLAS. Elles doivent pourtant servir au quotidien : un rappel à l'heure de la prise, « C'est pris » d'un geste, un stock qui baisse, une ligne sur la liste de courses.

Trois fuites possibles : la base (un dump, une sauvegarde volée, un accès `psql`), les écrans qui ne sont pas la zone santé (cockpit, recherche ⌘K, journal, notifications sur l'écran verrouillé de l'iPhone), et Claude.

## Décision

- **Chiffrement de tout ce qui dit quelque chose** (AES-256-GCM, clé de SYLAS, [ADR 0007](0007-secrets-et-chiffrement.md)) : nom et consignes d'un traitement, titre et notes d'un problème de santé, nom et notes d'un vaccin, motif et notes d'un rendez-vous, spécialité d'un soignant. Chaque champ a son **contexte** lié à la ligne et à la colonne (`health:treatment:<id>:name`…) : un chiffré recopié ailleurs ne se déchiffre pas. Ces champs ne sont donc pas cherchables, c'est voulu.
- **Titres génériques** : les éléments de santé s'appellent « Traitement », « Problème de santé », « Vaccin », « Rendez-vous médical » ; la recherche, les liens et le journal ne disent rien. Le journal et l'audit ne contiennent jamais un nom, une dose ni une heure de prise (`health.intake_recorded` : un statut et un nombre).
- **« Discret »** : un médicament l'est par défaut, un complément non (Alex choisit). Le nom d'un traitement **non discret** est traité comme une donnée ordinaire hors de la zone santé : il donne son nom à la tâche « Racheter » et à la ligne de courses (et donc à ce que l'assistant peut lire de ces tâches). Un traitement discret n'apparaît jamais hors de la zone santé : tâche « Racheter un traitement (voir Santé) », pas de ligne de courses.
- **Zone santé** (`/sante`) : il faut une connexion de **moins de 10 minutes** (Face ID) ; chaque ouverture est notée à l'audit (`health.record_viewed`, sans contenu). Toutes les routes qui lisent ou écrivent le dossier exigent la même connexion récente.
- **Exception pour le geste du quotidien** : « C'est pris » pour un créneau (« 8 h : 2 à prendre ») marche avec la seule session, depuis le cockpit ou la page qu'ouvre la notification, **sans lire ni montrer un nom**. Le détail (pris ou sauté un par un, prises « au besoin ») demande la connexion récente.
- **Notifications sans nom** : « Prises de 8 h : 2 à prendre ». Un créneau n'est plus rappelé après 3 heures. Un rappel de vaccin crée une tâche « Rappel de vaccin à prévoir (voir Santé) ».
- **Rien chez Claude** : aucune donnée de santé n'entre dans un prompt. L'outil de recherche de l'assistant écarte les éléments de santé ; le briefing du matin dit les heures de prise dans des lignes ajoutées par SYLAS **après** la réponse de Claude.
- **Rendez-vous dans l'agenda** : facultatif, sous un titre **neutre** choisi par Alex (« Rendez-vous », « Dentiste ») ; motif et notes restent chiffrés dans SYLAS.
- **Stock** : une prise retire la dose, l'annuler la rend ; un verrou sur le traitement empêche un double appui de décompter deux fois. La règle « Rappels de prise et stock » traite **une seule fois par épisode** de stock bas (marqueur `low_stock_handled_at`, levé quand le stock repasse au-dessus du seuil) : cocher la tâche sans mettre le stock à jour ne la fait pas revenir.
- **Liste de courses** dans SYLAS seulement (choix d'Alex), pas dans Rappels d'Apple.
- « Retirer » un élément du dossier l'archive (il disparaît des écrans, son contenu reste chiffré) et le note à l'audit.

## Conséquences

- Un dump ou une sauvegarde ne révèle ni traitement, ni problème de santé, ni motif de rendez-vous, sans la clé (gardée hors de la base, dans Bitwarden).
- Un écran verrouillé, une capture du cockpit ou une recherche ne trahissent rien.
- Pas de recherche dans le contenu du dossier, pas de statistiques sur les noms : c'est le prix du chiffrement.
- Les tests d'intégration vérifient qu'aucun nom n'apparaît en clair dans la base, le journal, l'audit ni les notifications.

## Alternatives écartées

- **Chiffrer la base entière** (disque, `pgcrypto`) : protège un disque volé, pas un dump ni une sauvegarde lue avec les identifiants de la base.
- **Apple Santé (HealthKit)** comme source : pas d'API côté serveur ; le lot 5 lira les mesures par Health Auto Export, pas les traitements.
- **Notifications avec le nom du médicament** : plus pratiques, mais lisibles par n'importe qui sur l'écran verrouillé.
- **Laisser Claude rédiger le rappel de prise** : aucun gain qui justifie d'envoyer une donnée de santé à un service externe.
