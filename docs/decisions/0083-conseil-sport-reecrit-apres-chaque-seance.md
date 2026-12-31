# 0083 — Conseil sport par IA : réécrit seul après chaque séance

- **Date** : 2026-12-31
- **Statut** : Acceptée (réponse d'Alex du 31 décembre 2026 à « veux-tu que le conseil se réécrive seul après chaque séance, avec un plafond ? » : « oui mais garde historique et pas de plafond, juste après chaque séance »)
- **Lot** : refonte des écrans Sport. Amende [0079](0079-conseil-sport-par-ia.md) sur un point : « à la demande seulement ».

## Contexte

L'ADR 0079 n'écrit le conseil que sur un clic d'Alex, pour qu'aucune dépense ne se fasse sans lui ; l'écriture après chaque séance y était une option écartée, à décider par lui. Depuis l'ADR 0082, l'écran dit qu'un conseil date (« 2 séances faites depuis »). Alex a tranché : le conseil doit se réécrire seul.

## Décision

- **Une règle du centre d'automatisations**, « Conseil réécrit après chaque séance » (`conseil-apres-seance`), écoute l'arrivée d'une séance (`sport.workout_recorded`) et réécrit le conseil par le même chemin que le bouton (`refreshAdvice`) : mêmes faits, même validation, même chiffrement, même passerelle.
- **Rien ne change sur ce qui part ni à qui** : sans la catégorie « Sport et forme » cochée pour un fournisseur, la règle ne fait rien.
- **Pas de plafond propre**, comme demandé. Deux garde-fous, qui ne sont pas des plafonds :
  - une séance de plus de trois jours (un historique importé) ne réécrit rien ;
  - plusieurs séances reçues d'un coup ne font qu'une réécriture : la première écrit un conseil qui connaît déjà les autres.
- **Le budget général de l'IA reste la limite** (plafond en euros de Réglages › IA, contrainte non négociable du plan directeur) : budget atteint ou clé absente, la règle note « rien à faire » et le dernier conseil reste affiché.
- **La règle est allumée par défaut** et se coupe dans Automatisations, comme les autres. Son coût se lit dans Réglages › IA, usage « Conseil sport ».
- **Historique** : chaque conseil écrit, à la demande ou par la règle, est gardé par l'historique du conseiller (table `sport_advice_log`, #358). Cette décision n'ajoute pas d'autre historique.
- Le bouton « Actualiser » reste, avec sa limite de six demandes par heure.

## Conséquences

- Le journal des automatisations dit seulement si le conseil a été réécrit ; jamais son texte ni un chiffre de la séance.
- Coût : un appel par séance récente (ordre de grandeur de l'ADR 0079 et 0082 : environ 1 800 jetons d'entrée et 700 de sortie).
- Une réponse illisible de l'IA ne remplace pas le conseil gardé et ne compte pas comme une panne de la règle.

## Options écartées

- **Un plafond d'un conseil par jour** : proposé, refusé par Alex.
- **Réécrire aussi pour les séances anciennes** : un import d'archive ferait des dizaines d'appels pour un même résultat.
