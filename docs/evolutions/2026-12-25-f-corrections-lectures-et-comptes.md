# Santé : corrections après relecture (lectures plafonnées, pesée comptée deux fois, survol lent)

- **Date** : 25 décembre 2026
- **Branche** : `claude/sante-corrections`, partie de `main` à `a6bf9a1`
- **Demande d'Alex** : « corrige si bug sur PR précédente » (25 décembre 2026). Relecture des lots A, B et C fusionnés. **Aucune migration.**

## Défauts corrigés

1. **Une lecture d'observations s'arrêtait en silence** (`readObservations`, depuis #200) : 5 000 lignes par défaut, 20 000 au plus. Avec une montre qui envoie l'oxygène et la fréquence respiratoire plusieurs fois par nuit, ce plafond se touche en quelques mois. Conséquences possibles, sans aucun message :
   - **« Effacer les mesures de cette provenance »** (Santé › Appareils) pouvait laisser les plus anciennes en place en annonçant un nombre incomplet ;
   - **l'import de fichier** pouvait ne pas voir une mesure déjà reçue et l'importer en double ;
   - **Santé › Mesures** et le **rapport** pouvaient comparer une période à une période d'avant amputée, et sous-compter les observations.

   Correction : la lecture va **jusqu'au bout, page par page** (5 000 lignes par requête, reprise exacte après la dernière ligne lue, même ordre qu'avant). Une limite n'existe plus que si l'appelant la demande (« les N plus récentes »).

2. **Une pesée comptait deux fois** dans « mesures » des derniers envois d'Apple Santé (Réglages › Sport) : une fois comme poids du jour, une fois comme observation. Elle compte maintenant une fois.

3. **Survol lent des courbes sur une longue période** (« Tout », plusieurs années) : chaque point cherchait son jour dans la liste entière à chaque mouvement. Un index le donne directement.

4. **Paramètre répété dans l'adresse** (`?periode=7&periode=90`) : il arrivait en liste et pouvait être lu de travers ; seul un texte simple est lu, sinon 30 jours.

## Tests

- Intégration : `tests/integration/sante-observations.integration.ts` (lecture page par page identique à la lecture entière, pages de 1, 2 et 3 lignes avec trois observations à la même seconde ; limite demandée à cheval sur plusieurs pages ; pesée comptée une fois dans la ligne de réception).
- Unitaire : `tests/unit/sante-periodes.test.ts` (paramètre en liste).

## Limites

- Aucun de ces défauts n'a été observé sur des données réelles : ils viennent d'une relecture du code. Le plafond n'a pu jouer que si plus de 5 000 observations existaient déjà.
- Lire tout l'historique déchiffre plus de lignes sur une très longue période : la page reste bornée à cinq ans.
