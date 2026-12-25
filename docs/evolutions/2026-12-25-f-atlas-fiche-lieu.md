# Atlas — la fiche d'un lieu : favori, note, visite à la main, fusion de deux fiches (25/12/2026)

Suite de l'atlas, sur la branche `claude/atlas-souhaits` (même pull request que [la liste de souhaits](2026-12-25-e-atlas-souhaits.md) : les deux lots touchent la même page).

## Ce qui change

- **Favori et note** (fiche d'un lieu, « En bref ») : un bouton « Mettre en favori » et « Ma note » de 1 à 5. Donnés par Alex seulement : un import ne les touche pas, SYLAS n'en déduit rien. Le favori se voit aussi dans la liste des lieux.
- **Ajouter une visite à la main** (« Voyages et visites ») : un jour passé, ou du premier au dernier jour. Elle élargit le premier et le dernier jour connus du lieu ; le premier lieu visité d'un pays le « découvre », comme pour toute visite.
- **« Le même lieu en double ? »** : la fiche propose celles qui pourraient être le même lieu (au même endroit, à 2 km au plus, ou du même nom dans le même pays). On en choisit une, on lit l'aperçu, puis « Fusionner ».

## La fusion

La fiche ouverte est **gardée**, l'autre est **absorbée** puis retirée.

- Passent sur la fiche gardée : les étapes de voyage, les billets du Hall of Fame, les mentions des notes de voyage (sans doublon).
- Les jours de visite s'élargissent (le plus ancien premier jour, le plus récent dernier jour). Sans visite datée, « j'y suis allé » l'emporte sur « souhait », qui l'emporte sur « à confirmer ».
- Ce que la fiche gardée dit déjà n'est jamais remplacé. L'autre ne remplit que les cases vides : pays, ville, région, position (latitude et longitude ensemble), note, détail du souhait. Favori : oui si l'une des deux l'est.
- L'aperçu liste ce qui bouge, les cases remplies, les cases où les deux fiches diffèrent, et signale deux pays différents. Il fait les mêmes calculs que la fusion et n'écrit rien.
- **Elle ne se défait pas d'un geste.** Les repères d'import de la fiche absorbée restent sur elle : un réimport du même export la reconnaît comme retirée par Alex et ne la recrée pas.

## Comment

- Migration `202612251703_atlas_fiche_lieu.sql` : colonnes `places.favorite` et `places.rating`. Additive ; non appliquée en production. Non accordées au rôle des proches.
- `src/domains/travel/place-merge.ts` : `mergePreview`, `mergePlaces`, `mergeCandidates`. `places.ts` : `addPlaceVisit`, favori et note dans `updatePlace`.
- Actions : `travel.place.visit` et `travel.place.merge`, toutes deux avec validation d'Alex pour une IA. Favori et note passent par `travel.place.update`.
- Routes : `POST /api/voyages/lieux/:id/visites`, `POST /api/voyages/lieux/:id/fusion`. L'aperçu est dans l'adresse (`?fusion=<id>`), rendu par le serveur.
- Événement `travel.place_merged` (trois nombres) et ligne d'audit `travel.place_merged` (la fiche gardée et l'identifiant de la fiche absorbée, aucun nom).

## Ce que ce lot ne fait pas

- Un lieu ne garde que son premier et son dernier jour : pas de liste de visites distinctes saisies à la main (les séjours datés restent les étapes de voyage).
- Photo de couverture d'un lieu, restaurants, hôtels, météo : rien.
- Le favori n'a pas de couleur propre sur la carte ; l'export ne contient ni favori ni note.
- La fusion ne déplace que les mentions (`mentions`) ; un autre lien manuel vers la fiche absorbée reste sur elle.
- Les accompagnants suivent leur étape, donc la fiche gardée, sans traitement particulier.
