# 0079 — Conseil sport par IA : une catégorie « Sport et forme », éteinte par défaut

- **Date** : 2026-12-30
- **Statut** : Acceptée (réponses d'Alex du 28 décembre 2026 : « Une IA », fournisseur « Claude (Anthropic) », données « objectifs et courses, forme du jour, mesures de santé », séances et séries « Oui » ; maquette « Conseiller par IA, version 2 » validée le 29)
- **Lot** : hors lot. Amende [0024](0024-sante-chiffree.md) (« rien chez Claude ») et [0028](0028-sport-apple-sante-et-strava.md) (« rien du sport ne part chez Claude ») sur un point précis.

## Contexte

SYLAS propose déjà une semaine d'entraînement par des règles locales (plan unique 44). Alex veut un avis écrit par une IA, qui lit ses séances, ses séries, ses objectifs, sa forme du jour et son sommeil. Les ADR 0024 et 0028 l'interdisaient : aucune donnée de santé ni de sport ne partait chez un fournisseur.

## Décision

- **Une nouvelle catégorie de données, `sante` (« Sport et forme »)**, à côté de `publique`, `personnelle`, `tiers` et `finances`. Elle couvre : les séances de SYLAS, les séries de la dernière séance de salle, les objectifs de course, la forme du jour et le sommeil des sept dernières nuits.
- **Aucun fournisseur ne la reçoit par défaut.** Alex la coche lui-même, fournisseur par fournisseur, dans Réglages › IA (chaque changement est noté à l'audit). Tant qu'elle n'est pas cochée, le comportement des ADR 0024 et 0028 est inchangé : rien ne part, et l'écran le dit.
- **Un seul usage l'envoie : `conseil-sport`** (Claude Sonnet par défaut, sans outil, sorties structurées). Avec Ollama branché, le même usage peut tourner sur la machine d'Alex : rien ne quitte alors son réseau.
- **À la demande seulement** : un bouton « Demander un conseil ». Pas d'appel automatique, donc pas de dépense surprise ; au plus six demandes par heure. Chaque appel passe par la passerelle (clé, plafond en euros, journal des appels).
- **Ce qui ne part jamais**, même la catégorie cochée : le cache de l'API Strava (son accord interdit de nourrir une IA), les traces et les lieux, les notes, la fréquence cardiaque, les traitements, examens et documents de la zone santé.
- **Le conseil est un texte, plus une semaine proposée.** Le texte s'affiche, daté et signé du fournisseur. Pour la semaine, l'IA ne peut que choisir un jour et une séance du **catalogue d'Alex** (ses séances types et ses modèles de sortie, sous des références) : elle ne peut rien inventer. SYLAS trouve l'heure dans l'agenda, qui ne part pas. **Rien ne s'inscrit sans Alex** : il coche, puis « Inscrire » ; tout ou rien, sans chevauchement, comme le plan 44. La réponse est validée (textes bornés, références inconnues et dates hors période écartées) et gardée chiffrée ; l'audit note qu'un conseil a été demandé, jamais son contenu.

## Conséquences

- La santé reste « chiffrée, rien en clair hors de la zone santé » (0024) : seul un résumé (niveau de forme, moyenne de sommeil, nombre de nuits courtes) entre dans les faits, et seulement après l'accord d'Alex.
- Le conseil par règles locales (plan 44) reste, sans IA. Les deux inscrivent par le même chemin (`planSession`) et les mêmes vérifications.
- Un fournisseur qui entraîne ses modèles sur les données ne reçoit que `publique` : il ne peut pas recevoir `sante`, quoi qu'on règle (règle du lot 18, inchangée).
- Le coût s'ajoute au budget de l'IA (un appel Sonnet d'environ 1 500 jetons d'entrée et 600 de sortie par demande) ; il se lit dans Réglages › IA, usage « Conseil sport ».

## Options écartées

- **Appeler l'IA après chaque séance** (maquette : « Nouveau : course de ce matin ») : repoussé à une étape suivante, avec un plafond propre, pour ne pas dépenser sans qu'Alex le voie.
- **Laisser l'IA modifier ou annuler une séance déjà prévue** : écarté pour l'instant. Elle ne propose que des séances à ajouter, les jours libres.
- **Envoyer les données de Strava** : interdit par l'accord de l'API.
