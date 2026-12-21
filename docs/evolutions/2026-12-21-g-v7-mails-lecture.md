# 2026-12-21 — G — Communication V7, étape 05A : les Mails en trois colonnes et la lecture synchronisée

Première partie de l'étape 05 du chantier [Communication V7](../communication/README.md) : M5 (navigation et
classement), M6 (liste et lecture), M7 (lecture synchronisée). Les Messages (MSG5, MSG7, MSG8) et le résumé (MSG6)
suivent en 05C et 05D ; la gestion restante des mails (sélection multiple, clic droit, annulation de 20 s,
corbeille, mise en attente) en 05B.

## Ce qui change pour Alex

- **Mails** s'ouvre en trois colonnes : le menu des vues à gauche, la liste au milieu (largeur réglable à la
  poignée, mémorisée), le fil à droite. Aucun fil n'est ouvert d'office : « Sélectionne une conversation ».
- **Menu** : choix du compte ; Important (seulement ce que tu as étoilé) ; Boîte de réception (sans newsletters ni
  promotions, sauf d'un expéditeur favori de l'annuaire) ; À traiter ; tes projets existants ; les 22 catégories en
  cinq sections repliables, qui se souviennent d'être ouvertes ; Envoyés, Brouillons, Archives, Indésirables,
  Corbeille, Tous les mails. Les anciennes adresses (`?vue=factures`, `/mails/<id>`) répondent toujours.
- **Liste** : une ligne par conversation (le fil du fournisseur, jamais l'objet seul), avec l'heure, le nombre de
  messages, l'extrait du mail — ou le résumé de l'IA à la demande — et le projet. Un code de connexion ne s'affiche
  pas dans l'aperçu. Tous / Lus / Non lus ; le fil ouvert reste dans « Non lus » même devenu lu.
- **Gestes au survol ou au focus** : Important, Lu / Non lu, Archiver, Aperçu. Ils n'ouvrent pas le fil et ne le
  marquent pas lu.
- **Fil** : du plus ancien au plus récent, non-lus dépliés, lus repliés, « Nouveaux messages », « Tout développer »,
  « Marquer tout le fil comme lu », catégories à cocher, nom de l'expéditeur qui ouvre la fiche flottante.
- **Lu pour de vrai** : un mail devient lu quand son contenu est affiché, déplié, visible au moins à moitié dans
  un onglet visible, pendant 0,7 s. Il le devient alors aussi chez Gmail ou Outlook. Ni le survol, ni l'aperçu, ni
  un chargement raté ne le marquent. « Non lu » le laisse non lu jusqu'à ta prochaine ouverture. Tant que le
  fournisseur n'a pas confirmé, le fil dit « Synchronisation en attente ». Aucun accusé de lecture n'est envoyé.

## Technique

- Migration `202612211459_mails_lecture_synchronisee.sql` (additive) : la boîte d'envoi accepte `mark_unread`,
  `star`, `unstar` ; index du fil par compte.
- `src/domains/mail/conversations.ts` (liste, vues, fil, codes masqués), `reading.ts` (lu, non lu, étoile ;
  l'inverse en attente s'annule), `outbox.ts` (les trois opérations, confirmées avant de toucher l'état local),
  `mailbox.ts` (une relève ancienne ne fait pas régresser une marque en attente), `categories.ts` (décocher la
  catégorie donnée par le tri l'écarte aussi). Connecteurs : Gmail (`UNREAD`, `STARRED`), Outlook (`isRead`,
  drapeau).
- Actions `mail.read.set` et `mail.star.set`, interdites aux agents ; routes `/api/mails/lecture`,
  `/api/mails/important`, `/api/mails/[id]/categories`.
- Tests : `mails-lecture.integration.ts` (11), `mails-conversations.test.ts` (5), `v7-mails.spec.ts` (6) ; `lot-02`
  et `lot-14b` suivent le nouvel écran (catégorie Newsletters dans sa section, résumé IA à la demande, Aperçu au
  survol).

## Ce qui reste

- 05B : sélection multiple (Maj, Cmd / Ctrl), clic droit et menu complet, Supprimer / Restaurer, annulation de 20 s
  avec file durable regroupée par compte, mise en attente personnelle, pages anciennes d'un fil.
- Suggestions « Important » avec motif ; règles fil / adresse / domaine avec portée et nombre ; Répondre à tous,
  Transférer et nouveau mail (étape 07).
- Droits insuffisants chez le fournisseur : l'échec s'affiche (« Synchronisation en échec »), sans encore proposer
  la reconnexion dans le fil.
- Les onglets de section « À traiter · Newsletters » du haut de page doublent en partie le nouveau menu : à retirer
  avec la mise à jour du plan du site (plan unique 02 le teste).
- Non vérifié : un vrai compte Gmail ou Outlook (seuls les faux fournisseurs des tests ont reçu les opérations).
