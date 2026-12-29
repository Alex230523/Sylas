# 2026-12-29 — B — « Ma carte », étape 2 : « Demander à la carte »

Deuxième étape de la maquette validée le 29/12. Reste l'étape 3 : la vue Lieux et « Voir leurs liens ».

## Ce qui change pour Alex

Au-dessus de la carte (vue Liens), un champ **Demander à la carte**. On écrit un nom ou une question ; la carte allume les bulles qui répondent, estompe les autres, et dit pourquoi.

| Question                                    | Ce que la carte fait                                                              |
| ------------------------------------------- | --------------------------------------------------------------------------------- |
| « Sans nouvelles depuis 6 mois »            | Allume les personnes dont le dernier échange connu date de plus de six mois       |
| « Qui peut m'aider en comptabilité ? »      | Allume les fiches où la compétence est notée et validée                           |
| « Qui parle néerlandais ? »                 | Allume les fiches où la langue est notée                                          |
| « Comment joindre Noé ? », « chemin vers… » | Écrit les chemins connus (« Toi → Jade → Noé ») et allume les personnes du chemin |
| « Jade »                                    | Allume les personnes dont le nom contient ce mot                                  |

Deux exemples sont proposés sous le champ. « Effacer » rend la carte entière.

## Choix

- **Aucune IA.** La question est lue par des règles, comme la recherche de SYLAS (`interpret`). Rien ne sort de SYLAS.
- **Lecture seule.** Une route GET réservée au propriétaire ; rien n'est écrit, ni journal d'audit ni événement.
- **Aucune donnée nouvelle.** Compétences : `exploreSkills` (validées seulement). Chemins : `findPaths` de « Qui connaît qui » (liens validés seulement). Dernier échange : les dates déjà sur la carte.
- Le silence et le nom se résolvent dans le navigateur : la carte connaît déjà les noms et les dates de ses bulles.
- Une personne **sans aucun échange connu** n'est pas comptée comme « sans nouvelles » : la réponse dit combien il y en a, sans conclure.
- Plusieurs fiches du même nom : la carte demande laquelle avant de chercher un chemin.
- La réponse dit ses limites : une absence n'est pas une absence de compétence, la disponibilité est inconnue, un chemin non noté peut exister.

## Limites

- Jamais vue avec le vrai carnet.
- Une personne qui répond mais n'est pas dessinée (filtrée, ou hors de la carte) est citée sous « Hors de la carte », avec un lien vers sa fiche.
- Les tournures comprises sont celles du tableau ; une autre phrase est lue comme un nom.
