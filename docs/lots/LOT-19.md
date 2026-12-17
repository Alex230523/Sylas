# Lot 19 — Hors ligne v1 : tâches, agenda, notes

- **Branche** : `lot-19-hors-ligne`
- **Livré le** : 17 décembre 2026, pour recette
- **Décision** : [ADR 0049](../decisions/0049-hors-ligne-v1.md) (remplace en partie l'[ADR 0011](../decisions/0011-pwa-et-notifications.md), qui excluait tout mode hors ligne)
- **Pourquoi** : le Masterplan (§8) demande de consulter et modifier l'essentiel sans connexion. Sans Tailscale (avion, train, réseau coupé), SYLAS ne s'ouvrait plus du tout.

## Ce qui change pour Alex

- **Rien à faire** : chaque page de SYLAS tient à jour, toutes les 10 minutes, une copie chiffrée sur l'appareil.
- **Sans réseau**, n'importe quelle adresse de SYLAS ouvre la page **Hors ligne** (« La page /taches demande le réseau : voici ta copie hors ligne »). On y trouve aussi un lien en bas du menu : « Copie hors ligne ».
- On y voit :
  - l'heure de la **dernière synchro** et le nombre de **modifications en attente** ;
  - les **tâches** actives : cocher, ajouter (titre, échéance, contexte), modifier le titre ou l'échéance ;
  - l'**agenda** des 30 prochains jours : lire, ajouter un événement (jour, heure ou toute la journée, durée, lieu) ;
  - les **notes** récentes : lire, en écrire une nouvelle. Une note existante se modifie en ligne, pour ne pas perdre sa mise en forme.
- **Au retour du réseau**, tout part tout seul (ou au bouton « Synchroniser maintenant »).
- **Si une tâche a changé ailleurs** pendant qu'Alex la modifiait hors ligne, rien n'est écrasé : la section « À trancher » propose « Garder la version du serveur » ou « Réappliquer ma modification ».
- **À la déconnexion**, ce qui attend part si possible, puis la copie et sa clé sont effacées de l'appareil.

## Périmètre livré

| Fonction                                                                                       | Où                                                                                           |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Copie pour l'appareil : tâches actives (500), agenda 30 jours, 100 notes récentes, contextes   | `src/domains/offline/snapshot.ts`, `GET /api/hors-ligne/donnees`                             |
| File d'attente côté navigateur (pure) : créer, modifier, fusionner, conflits, refus, affichage | `src/domains/offline/queue.ts`                                                               |
| Retour du réseau : opérations rejouables, conflit de version, refus notés                      | `src/actions/offline.ts`, `POST /api/hors-ligne/operations`, table `offline_operations`      |
| Copie chiffrée (AES-GCM, clé WebCrypto non exportable) dans IndexedDB, verrou entre onglets    | `src/components/offline/store.ts`                                                            |
| Synchro : à l'ouverture, toutes les 10 minutes, au retour du réseau, au bouton                 | `src/components/offline/sync.ts`, `offline-keeper.tsx`                                       |
| Page Hors ligne                                                                                | `src/app/hors-ligne/page.tsx`, `src/components/offline/offline-app.tsx`, `offline-lists.tsx` |
| Service worker : garde la page et ses fichiers, y ramène toute navigation sans réseau          | `public/sw.js`                                                                               |

## Règles

- **Le service worker ne garde aucune donnée.** Il ne met en cache que la page `/hors-ligne` (une coquille vide, la même pour tous) et les fichiers de code, de style et de police qu'elle nomme. Jamais une route `/api`, jamais une autre page.
- **Les données vivent chiffrées dans le navigateur.** La clé est créée par l'appareil et ne peut pas en sortir : copier le disque ne donne qu'un texte chiffré. Un appareil déverrouillé, lui, montre tout (limite écrite dans l'ADR).
- **Rien de sensible dans la copie** : ni santé, ni mails, ni finances, ni journal. Seulement tâches, agenda et notes.
- **Le serveur applique par la couche d'actions**, avec les droits d'Alex et dans l'ordre où il a agi : mêmes événements, même audit, mêmes règles qu'en ligne.
- **Renvoyer ne double rien** : chaque opération porte un identifiant choisi par le navigateur, gardé 90 jours.
- **Un conflit est montré, jamais écrasé** : une modification porte la version de la tâche vue par Alex. Deux modifications de la même tâche hors ligne n'en font qu'une.
- **Pas de suppression hors ligne** en version 1.
- **iOS** : Safari ne synchronise pas en arrière-plan ; la synchro part à l'ouverture de SYLAS. Il peut aussi effacer la copie d'une application peu utilisée : la page dit alors « Jamais synchronisé sur cet appareil ».

## Tests

- **Unitaires** : `tests/unit/offline-queue.test.ts` (opérations acceptées par le schéma du serveur, fusion, correction d'une création, affichage, réponses rangées, conflit réappliqué).
- **Intégration** : `tests/integration/offline.integration.ts` (contenu de la copie, application et rejeu sans doublon, modification, conflit puis réapplication, refus qui n'arrête pas la suite, journal de 90 jours).
- **Bout en bout** : `tests/e2e/lot-19.spec.ts` (réseau coupé par le navigateur : la page vient du service worker, la copie du navigateur ; trois gestes en attente ; une autre adresse ramène à la copie ; retour du réseau ; conflit tranché ; axe).

## Mise à jour

`~/SYLAS/app/deploy/mettre-a-jour.sh` applique la migration `0048_hors_ligne.sql`. Ensuite, ouvrir SYLAS une fois en ligne sur chaque appareil : la copie et la page se préparent d'elles-mêmes. Procédure de vérification : [runbook Hors ligne](../runbooks/hors-ligne.md).
