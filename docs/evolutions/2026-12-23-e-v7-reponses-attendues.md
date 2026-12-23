# 2026-12-23 — E — Communication V7, étape 10A : en attente de réponse (12.1)

Première partie de l'étape 10 du chantier [Communication V7](../communication/README.md). L'écran est écrit avec les
jetons du [style Givre](../decisions/0057-style-givre.md), dans sa propre feuille (`followups.module.css`).

## Ce qui change pour Alex

- **Mails › En attente de réponse** : pour chaque mail suivi, qui doit répondre, le projet, la date d'envoi, le temps
  écoulé, la prochaine relance et l'état (En attente, À relancer, Relance prête, Réponse partielle, Non remis).
- **Suivre** une réponse à l'envoi, aussi pour un **nouveau mail**, ou après coup depuis un fil déjà envoyé. Quand le
  texte pose une question, la fenêtre de rédaction le propose ; elle ne coche jamais à sa place.
- **Plusieurs destinataires** : la réponse de l'un ne ferme plus le suivi des autres.
- **Une absence, un accusé automatique ou un échec de livraison ne sont plus pris pour une réponse.** Un échec de
  livraison donne une notification.
- **Délai** réglable par projet, puis pour un seul fil. Sans réglage : 5 jours, comme avant.
- **Relancer** ouvre un brouillon modifiable, adressé à ceux qui manquent, avec ce qui manque encore. Rien ne part seul.
- **« Réponse possible sur WhatsApp »** (ou une autre messagerie), dans le suivi et dans Aujourd'hui : date, personne,
  motif, court extrait, liens vers les deux conversations. Quatre choix : Clôturer la relance, Réponse partielle, Sans
  rapport, Plus tard. Rien n'est clos ni décalé tant qu'Alex n'a pas choisi.
- **Clore** et **Rouvrir** à la main ; terminer la tâche liée clôt aussi le suivi.
- **Corrigé** : répondre à son propre mail envoyé écrivait à soi-même ; la réponse va maintenant à ses destinataires.

## Technique

- Migration additive `202612231213_mails_suivis.sql` : `mail_followups`, `mail_followup_recipients`,
  `mail_followup_delays`, `mail_followup_decisions`. Les suivis en cours sont repris depuis leurs tâches.
- La tâche « Réponse attendue » reste la seule à porter l'échéance : pas de tâche en double. Un verrou par fil range deux
  clics l'un derrière l'autre.
- `followup-rules.ts` (pur, sans IA), `followups.ts`, `followup-elsewhere.ts`. La règle « En attente de réponse » s'en
  sert ; sa désactivation arrête l'ouverture et la fermeture automatiques, pas les gestes à la main.
- Une réponse possible exige tout ceci : une adresse portée par une seule fiche, une conversation directe reliée à cette
  fiche, un message entrant postérieur à l'envoi, et un mot de l'objet ou deux mots de la demande. Les fils privés et
  exclus ne sont pas lus. Elle est calculée à l'affichage, jamais enregistrée ; seul l'identifiant d'un message tranché l'est.
- Actions `mail.followup.*`. Le journal ne contient que la sorte de changement.
- Tests : `mail-followup-rules.test.ts` (8), `mails-suivis.integration.ts` (16), `mails-suivis-reprise.integration.ts` (1), `v7-suivis.spec.ts` (4).
- Tests adaptés : `v7-mails-gestion` vise « En attente » exactement (le menu a deux entrées voisines) ; `v7-messages-alertes`
  analyse les réglages en bas de page. La barre flottante de Givre passait devant un bouton au milieu du défilement, ce
  qui faisait échouer le bout en bout de `main` depuis les fusions de #184 et #185.

## Limites

- Le rapprochement se fait sur des mots : une réponse « ok pour moi » n'est pas proposée. C'est voulu (la proximité dans
  le temps ne suffit pas).
- Un avis d'échec se reconnaît à son expéditeur ou à son objet, en français, anglais et néerlandais.
- Un nouveau mail suivi apparaît quand sa copie envoyée revient de la boîte (prochaine relève).
- Vérifié avec des comptes et des messages fictifs seulement : ni vraie boîte Gmail ou Outlook, ni vraie relève du Mac.
- Aujourd'hui garde sa composition : elle sera refaite au lot 2 de Givre.

## Ce qui reste (étape 10)

- 10B : « Transformer en… » (12.2) et la section Communications d'Aujourd'hui (12.4), sur la maquette Givre « À traiter ».
- 10C : relations à entretenir, cadeaux et anniversaires, historique des changements, préparer un rendez-vous (C12).
- 10D : recette complète (MSG10, M13, critères Contacts), matrice des résultats, captures, limites par source.
