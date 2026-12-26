# 0067 — Traduction des messages : le moteur de Firefox sur la machine de SYLAS

- **Date** : 2026-12-26
- **Statut** : Acceptée
- **Étape** : Communication V7, 17D (MSG9)

## Contexte

La V7 demande une traduction facultative, activable par conversation : la langue affichée, l'original à un appui, les deux versions d'une réponse avant validation, les noms, chiffres, liens et horaires conservés, et aucune transmission distante. L'assistant de rédaction traduit déjà un passage, mais par Claude et sur demande : pas question d'y faire passer les messages des autres.

## Décision

- **Moteur** : [Bergamot](https://github.com/browsermt/bergamot-translator) (MPL-2.0), celui des traductions de Firefox, en WebAssembly (`@browsermt/bergamot-translator` 0.4.9, empreinte dans `package-lock.json`). Rien à compiler : la même image sert au Mac et au NAS.
- **Modèles** : ceux que Firefox installe aujourd'hui (« base-memory », version 2), chacun vérifié par l'empreinte que Mozilla publie. Ils passent tous par l'anglais : le néerlandais vers le français en enchaîne deux.
- **Langues** : néerlandais, anglais et allemand vers le français, et l'inverse pour répondre.
- **Deux conteneurs**, profil Docker facultatif « traduction » : `traduction-modeles` a Internet et vérifie les modèles ; `traduction` traduit, sur un réseau **sans Internet**, sans port publié, disque en lecture seule. Seul le web le joint.
- **Un processus par sens**, remplacé quand la langue change et arrêté après cinq minutes : la mesure a montré que le moteur s'arrête net quand trop de modèles s'y succèdent, et un processus fini rend sa mémoire.
- **Rien n'est enregistré** : une traduction vit dans l'écran ouvert. Un message modifié, supprimé ou exclu ne laisse donc pas de copie. Seul « Traduire ce fil » est gardé.
- **Nulle part ailleurs** : ni liste, ni notification, ni recherche, ni résumé, ni « Rattraper ».
- **Vérifier plutôt que promettre** : SYLAS remet les montants dans l'écriture de la langue d'arrivée, puis compare les chiffres, liens et noms ; ce qui manque est écrit sous la traduction. Seuls les liens de l'original sont cliquables.
- **Langue devinée sur place** par les petits mots ; dans le doute, SYLAS ne traduit rien de lui-même et laisse Alex choisir.
- **Pas de service distant** : `SYLAS_TRANSLATION_URL` refuse toute adresse qui n'est pas un conteneur voisin ou la machine elle-même.

## Mesures

Faites le 26/12/2026 dans la CI (arm64, 4 cœurs), sur 30 messages inventés. Ce n'est ni le Mac d'Alex, ni de vrais messages.

- 60 à 200 ms par phrase, 0,6 s pour la première (chargement) ; 450 Mo de mémoire pour un sens direct, 650 Mo pour un sens qui passe par l'anglais ; 220 Mo sur le disque.
- Heures, dates, liens et prénoms : tous conservés dans cet essai. Un montant était mal écrit (« 1,250,50 € » pour « €1,250.50 ») : SYLAS le corrige.
- **Le sens est bon, pas toujours exact.** « 't Komt wel goed » (ça va s'arranger) devient « tu vas bien » ; « straks » (tout à l'heure) disparaît ; « guards » (les protections d'un fauteuil) devient « gardes » ; « vous » et « tu » se mélangent. Ces erreurs-là, SYLAS ne les voit pas : l'original reste à un appui, et une réponse montre ce qu'elle redonne en français.

## Conséquences

- Aucun coût, aucune clé. Sans le profil, aucun bouton « Traduire ».
- Le moteur publié sur npm date de 2022 ; les modèles, de 2025. S'il cesse de lire les prochains modèles, il faudra le construire depuis le dépôt de Mozilla. Dependabot suit le paquet.
- Un message de plus de 8 000 caractères n'est pas traduit.

## Alternatives écartées

- **DeepL, Google** : les messages des proches sortiraient de la machine.
- **LibreTranslate** : une image plus lourde, une interface et une API de plus à surveiller, sans avantage mesuré ici.
- **Claude** : même objection que les services distants, et un message reçu est un contenu externe.
