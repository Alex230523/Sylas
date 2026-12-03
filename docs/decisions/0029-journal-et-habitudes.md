# 0029 — Journal et habitudes : la journée notée par SYLAS, les mots d'Alex chiffrés

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 05

## Contexte

Le module Journal du lot 5 doit montrer les habitudes du jour et un journal pré-rempli avec la journée vécue (rendez-vous, lieux, séances), plus l'humeur. Alex tenait jusqu'ici un « Habits Tracker » et un « Daily Journal » dans Notion. Ses choix au démarrage : importer **les habitudes seulement** (le journal repart de zéro dans SYLAS), et un journal **pré-rempli avec un rappel le soir**.

Un journal intime est un contenu aussi sensible que la santé, mais il s'écrit chaque soir, souvent sur l'iPhone : demander une reconfirmation d'identité à chaque fois le ferait abandonner.

## Décision

- **Les habitudes vivent dans SYLAS** (`habits`, `habit_checks`) : chaque jour, certains jours de la semaine, ou un nombre de fois par semaine ; série (en jours ou en semaines), réussite sur 30 jours, bande des 14 derniers jours. On coche aujourd'hui ou l'un des 60 derniers jours, jamais l'avenir.
- **Une habitude peut se cocher seule** d'après une règle : une séance de sport (d'un sport, d'une durée minimale), une nuit assez longue, un nombre de pas, des minutes de pleine conscience (mesures d'Apple Santé, [ADR 0028](0028-sport-apple-sante-et-strava.md)). La règle « Habitudes cochées seules » passe à 22 h et dès qu'une séance ou des mesures arrivent, pour aujourd'hui et hier. **Une coche posée ou retirée par Alex gagne toujours** : la règle ne touche jamais un jour déjà réglé.
- **Une entrée de journal par jour** (`journal_entries`), rattachée à un élément `journal_entry` dont le titre ne dit que la date (« Journal du 3 décembre 2026 »). L'**humeur** (1 à 5) est en clair : la bande des 30 derniers jours s'affiche sans déchiffrer. Le **texte** est chiffré (contexte `journal:entry:<id>:text`).
- **La journée est photographiée** : rendez-vous de l'agenda, lieux (rendez-vous et arrivées à la salle), séances faites, tâches faites, habitudes. Tant qu'elle ne l'est pas, l'écran la montre telle qu'elle est connue ; la photographie est prise à la première écriture, par la règle « Journal du soir » (21 h 30) ou par « Mettre à jour la journée », et gardée chiffrée (`journal:entry:<id>:facts`) : relire un jour, c'est le relire tel qu'il était.
- **Le rappel du soir** ne dit rien du contenu (« Ton journal du jour t'attend »), une fois par jour, seulement si rien n'est écrit.
- **Pas de reconfirmation d'identité pour le journal**, contrairement à la santé : la session de SYLAS (passkey ou mot de passe + TOTP, Tailscale) suffit. En contrepartie : rien ne part chez Claude, rien dans une notification, le texte n'est pas cherchable (seul le titre daté l'est), les événements (`journal.entry_written`, `journal.day_captured`, `habit.*`) ne portent aucun contenu.
- **`/journal` est le journal d'Alex.** Le journal technique de SYLAS (événements et audit) passe sous Réglages › Journaux (`/reglages/journaux`).
- **Import du Habits Tracker de Notion** (`npm run import:notion -- --habitudes <id>`), même méthode que l'[ADR 0016](0016-import-notion.md) : lecture seule, essai puis `--appliquer`, rejouable. Chaque case à cocher de la base devient une habitude, chaque case cochée une coche de ce jour-là ; une case vide n'importe rien, et une coche déjà dans SYLAS n'est jamais écrasée. Le Daily Journal n'est pas importé (choix d'Alex).

## Conséquences

- Le journal s'écrit en quelques secondes, sur le Mac comme sur l'iPhone ; une session volée ouvrirait le journal, comme elle ouvrirait les tâches et les mails (la santé et le coffre restent derrière la reconfirmation).
- La photographie de la journée garde ce qui était vrai ce jour-là, même si un rendez-vous est déplacé ensuite.
- L'humeur en clair permet les tendances sans clé ; c'est un chiffre de 1 à 5, sans mot.

## Alternatives écartées

- **Le journal dans la zone santé** (reconfirmation à chaque ouverture) : un geste de trop chaque soir, pour un contenu qu'Alex écrit lui-même.
- **Un résumé de la journée par Claude** : le journal partirait chez Claude ; la liste des faits suffit et ne coûte rien.
- **L'humeur chiffrée** : il faudrait déchiffrer trente lignes pour dessiner une bande ; un chiffre seul ne dit rien de la journée.
- **Importer le Daily Journal de Notion** : refusé par Alex.
- **Garder le journal technique sur `/journal`** : l'adresse la plus naturelle pour Alex aurait ouvert des listes d'événements.
