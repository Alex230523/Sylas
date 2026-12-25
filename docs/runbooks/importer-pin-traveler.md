# Importer ses exports Pin Traveler

Premier lot de l'atlas (24/12/2026). Tout se passe dans **Voyages › Sources et imports** ; rien ne part vers un service extérieur.

## Ce qui reste manuel chez Pin Traveler

L'export. Dans l'application : « Export Your Pins & Trips as CSV Files » (tutoriels officiels : pintraveler.net/tutorials). Tu obtiens `userPins.csv`, `userPlaces.csv` et `userTrips.csv`. Pin Traveler ne propose ni API ni synchronisation documentées : SYLAS ne s'y connecte pas. Coût de l'export : non précisé par la page des tutoriels — à vérifier dans l'application.

## Premier import

1. Voyages › Carte › **Importer** (ou Voyages › Sources et imports).
2. Choisis les trois fichiers ensemble (Mac : sélection multiple ; iPhone : Fichiers).
3. Lis l'**aperçu**. Rien n'est écrit à ce stade.
   - _Lieux sans visite datée_ : coche « Confirmer comme visités les lieux hors liste de souhaits sans visite datée » si c'est vrai pour presque tous, puis coche les exceptions. Sans choix, ils restent sur la carte en « À confirmer ».
   - _Doublons probables_ : pour chaque paire (même nom, à quelques mètres), choisis fusionner, garder les deux, ou décider plus tard.
   - _Lieux nommés dans une note_ : coche « Relier … à ce voyage » pour garder le lien. Ce n'est ni une étape ni une nuit.
   - _Points signalés_ : chaque ligne dit le fichier, la ligne, la cause et quoi faire.
   - _Toutes les lignes_ : tu peux en écarter une de ce lot.
4. **Confirmer l'import**. Le message dit ce qui a été créé, rapproché, mis à jour et ce qui attend. Un import ne supprime jamais rien.

## Ensuite

- **Réimporter** : exporte à nouveau et dépose les fichiers. Seules les nouvelles épingles sont créées. Une épingle retirée de Pin Traveler reste dans SYLAS ; un lieu que tu as retiré de SYLAS ne revient pas ; tes corrections (nom, pays, sorte, position) sont gardées.
- **Confirmer un lieu** un par un : Voyages › Lieux, « J'y suis allé », « Souhait » ou « Remettre à confirmer ».
- **Annuler un lot** : Sources et imports › Historique › « Annuler ce lot… ». SYLAS dit d'abord ce qui partirait et ce qui serait gardé (tout ce que tu as modifié ou relié depuis), puis attend ta confirmation.

- **Lire ses chiffres** : Voyages › Statistiques. Ouvre un chiffre pour voir sa méthode et ce qui le compose. Un lieu confirmé sans date compte depuis toujours, dans aucune année.
- **Rejouer** : Voyages › Chronologie. Seul ce qui est daté se rejoue ; donne un jour de visite à un lieu (dans Lieux) pour l'y faire entrer.

- **Mon réseau** : sur la fiche d'un voyage, « Noter un accompagnant » (tout le voyage ou une étape). Voyages › Réseau montre alors, pays par pays, qui y habite, qui tu y as rencontré et avec qui tu y as voyagé. Une rencontre n'est placée que si son lieu porte le nom d'un lieu de Voyages ou d'un pays.
- **Mon année** : Voyages › Mon année. Choisis l'année, lis le diaporama ou la version complète, règle l'ordre, le titre et ta conclusion. « Aperçu de partage » retire le budget et les noms ; « Imprimer ou enregistrer en PDF » en fait un fichier. Rien n'est publié.

- **Filtrer la carte** : Voyages › Carte, choisis une année, un pays, une sorte ou des statuts, puis « Afficher ». La carte et les listes suivent ; l'adresse garde le filtre. « Vue › Globe » montre la Terre en sphère (avec un fond de carte posé).
- **Couleurs de la carte** : en bas de Voyages › Carte, une couleur par statut, dans une palette de huit. Deux statuts ne peuvent pas avoir la même. « Couleurs d'origine » remet tout.
- **La carte en image** : Voyages › Sources et imports › « La carte en image ». SVG (s'agrandit sans perte, s'imprime) ou PNG ; monde entier ou resserrée sur tes lieux ; complète ou expurgée. Aucun nom de lieu n'y figure. La carte d'une seule année : Voyages › Mon année. Pour un PDF : ouvrir le SVG, puis « Imprimer › Enregistrer en PDF ».
- **La vidéo de l'année** : Voyages › Mon année › « Enregistrer la vidéo ». Le navigateur la fabrique sur place (une vingtaine de secondes) ; garde l'onglet affiché pendant ce temps. Depuis l'aperçu de partage, elle sort sans budget ni nom de contact.
- **Fiche d'un lieu** : clique sur un lieu (carte, Lieux, un chiffre) pour voir ses visites, ses personnes, sa provenance d'origine et ses voisins.
- **Exporter** : Voyages › Sources et imports › Exporter mes voyages. CSV, JSON, GeoJSON ou KML ; la colonne « Expurgé » donne une version à montrer (lieux visités, positions arrondies, sans note).

## Dossier surveillé du Mac (dépôt automatique)

Pour ne plus choisir les fichiers à la main : tu les poses dans un dossier iCloud, le Mac les dépose dans SYLAS, tu valides.

1. **Jeton** : Réglages › Raccourcis › Créer un jeton, portée « Voyages (dossier Pin Traveler du Mac, dépôt uniquement) ». Copie-le.
2. **Service**, dans le Terminal du Mac (le jeton est demandé sans s'afficher, et rangé dans le Trousseau) :

   ```bash
   /usr/bin/python3 -I ~/Sylas/app/mac/voyages/agent.py install
   ```

   macOS peut demander d'autoriser Python à lire iCloud Drive : accepte. Le service crée `iCloud Drive/SYLAS/Imports/PinTraveler/` avec « Traités » et « Erreurs ».

3. **Usage** : exporte depuis Pin Traveler, enregistre les CSV dans ce dossier (depuis l'iPhone : Fichiers › iCloud Drive › SYLAS › Imports › PinTraveler). En une à deux minutes, Voyages › Sources et imports affiche « à valider » : « Relire et importer… », l'aperçu, puis « Confirmer l'import ». Ou « Écarter ».
4. **État** : dans SYLAS, le panneau « Dossier surveillé du Mac » ; sur le Mac, `/usr/bin/python3 -I "$HOME/Library/Application Support/SYLAS-Voyages/agent.py" status`.

| Ce que tu vois                                 | Cause                                                      | Quoi faire                                                             |
| ---------------------------------------------- | ---------------------------------------------------------- | ---------------------------------------------------------------------- |
| Le fichier reste dans le dossier               | Pas fini d'arriver, ou SYLAS injoignable                   | Attendre : nouvel essai à chaque changement et tous les quarts d'heure |
| `jeton refusé` dans `status`                   | Jeton révoqué ou d'une autre portée                        | Nouveau jeton « Voyages », puis `agent.py token`                       |
| `dossier surveillé suspendu`                   | Tu l'as suspendu dans SYLAS                                | « Reprendre le dossier surveillé »                                     |
| Le fichier est dans « Erreurs »                | Pas un export Pin Traveler, trop gros (8 Mo), ou illisible | Le rouvrir ; l'importer à la main pour lire le détail                  |
| Rien n'apparaît alors que le fichier est parti | Rien de nouveau dedans, ou déjà déposé                     | Normal ; l'historique des dépôts le dit                                |

Arrêter : « Suspendre » dans SYLAS, ou `agent.py uninstall` sur le Mac (efface le jeton du Trousseau, garde le dossier et ses fichiers). Le service ne supprime jamais un fichier et ne lit rien d'autre dans iCloud. **Jamais essayé sur un Mac à ce jour** : les tests jouent le tri du dossier avec des réponses simulées.

## Sans fond de carte

La liste, les pays, les imports, l'historique, les statistiques, le réseau et le bilan marchent sans fond de carte. Avec un fond posé, la carte regroupe les lieux qui se touchent sous leur nombre (clique un groupe pour l'ouvrir), et la relecture comme le réseau s'y dessinent. Pour afficher la carte elle-même : [Carte sur le NAS](carte-sur-le-nas.md) (le dossier peut être sur le Mac).

## Sauvegarde

Les lieux, les lots et leur provenance sont dans la base : la sauvegarde habituelle de SYLAS les couvre. Garde tes CSV d'origine où tu veux ; SYLAS ne les conserve pas.

## État des fonctions

| Fonction                                                                                           | État                                                                         |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Import manuel, aperçu, réimport, annulation                                                        | testé (unitaire, intégration, bout en bout)                                  |
| Statuts « à confirmer », « visité sans date », « souhait » sur la carte                            | testé                                                                        |
| Liens « note → lieu », statistiques, chronologie et relecture                                      | testé                                                                        |
| Accompagnants, réseau international, bilan annuel (diaporama, partage expurgé, PDF par impression) | testé                                                                        |
| Cartes PNG et vidéo du bilan                                                                       | pas encore développé                                                         |
| Fiche d'une destination, exports CSV, JSON, GeoJSON, KML (complets ou expurgés)                    | testé                                                                        |
| Dossier iCloud surveillé (dépôt par le Mac, validation dans SYLAS)                                 | testé côté SYLAS ; agent du Mac testé en simulation, jamais lancé sur un Mac |
| Connexion directe à Pin Traveler                                                                   | bloquée : aucune interface officielle                                        |
