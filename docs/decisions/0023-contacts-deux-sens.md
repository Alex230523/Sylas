# 0023 — Contacts iCloud synchronisés dans les deux sens, CRM propre à SYLAS

- **Date** : 2026-12-03
- **Statut** : Acceptée
- **Lot** : 03

## Contexte

Le CRM du lot 3 doit partir des contacts de l'iPhone, pas les recopier une fois. Au démarrage du lot, Alex a choisi « dans les deux sens » : ajouter, modifier et supprimer une personne depuis SYLAS, comme pour l'agenda ([ADR 0014](0014-agenda-deux-sens.md)), toujours sur son action, la version d'iCloud gagnant en cas de conflit.

iCloud expose les contacts en CardDAV (RFC 6352) avec un mot de passe d'application ; chaque fiche est une vCard avec un ETag. Une vCard d'iCloud contient beaucoup plus que ce que SYLAS gère (photo, adresses, groupes, champs Apple `X-ABLabel`, dates personnalisées…). Un CRM a aussi besoin d'informations qu'iCloud ne connaît pas : relations, notes d'échanges, fréquence de relance, idées de cadeaux.

## Décision

- **Connecteur `icloud-carddav`** (module `crm`), serveur `https://contacts.icloud.com` par défaut ; l'identifiant Apple et le mot de passe d'application peuvent être repris de l'agenda (déchiffrés puis rechiffrés avec le contexte du connecteur des contacts, jamais renvoyés à l'écran). SYLAS essaie les identifiants avant d'enregistrer quoi que ce soit.
- **Même mécanique que l'agenda** : copie locale de la vCard **brute** (`crm_people.vcard`), lecture par comparaison des ETag (PROPFIND, puis `addressbook-multiget` des seules fiches changées), boîte d'envoi `crm_contact_outbox` (une opération en attente par personne, fusionnée), écritures conditionnelles `If-None-Match: *` / `If-Match`, réponse perdue repérée par l'empreinte de la fiche (`contactFingerprint`), conflit → **la fiche d'iCloud est gardée** et Alex reçoit une notification, 10 essais puis « Réessayer ».
- **SYLAS ne réécrit que ce qu'il gère** : nom (N, FN), organisation (ORG), fonction (TITLE), adresses mail (EMAIL), téléphones (TEL), anniversaire (BDAY), note (NOTE). Tout le reste de la vCard fait l'aller-retour intact (groupes `itemN.` et libellés Apple compris) ; `REV` est mis à jour. Un anniversaire sans année s'écrit à la manière d'Apple (`X-APPLE-OMIT-YEAR=1604`).
- Les **groupes** iCloud (fiches `X-ADDRESSBOOKSERVER-KIND:group`) sont ignorés : ce ne sont pas des personnes.
- **Propre au CRM, jamais envoyé à iCloud** : étiquettes, « important », relance tous les N jours, idées de cadeaux, champs libres, contexte, relations typées (`crm_relationships` : famille, partenaire, ami, collègue, client, autre), échanges (`crm_interactions`). Une lecture d'iCloud ne les touche jamais.
- **Personnes locales** : sans carnet modifiable (ou case décochée), une personne vit seulement dans SYLAS ; un carnet en lecture seule refuse les modifications des champs synchronisés.
- **Organisations** : un élément `organization` par nom (comparaison sans casse ni accents), relié aux personnes par la relation `member_of`, tenue à jour d'après le champ ORG de la fiche.
- **Historique des échanges** : la règle « Historique des échanges » (toutes les 15 minutes) relie les mails et rendez-vous aux personnes par leurs adresses, par les fonctions publiques des modules Mails et Agenda ; les notes d'Alex (appel, message, rencontre) s'ajoutent à la main. Une personne dont les adresses changent est reconstruite entièrement.
- **Message proposé** (« Prendre des nouvelles ») : Claude (Sonnet, effort bas) reçoit le prénom, la relation, le contexte, l'occasion, l'âge et le nombre de jours depuis le dernier échange — jamais une adresse, un numéro, une note ni un échange.

## Conséquences

- Aucune modification faite sur l'iPhone n'est écrasée en silence ; une fiche modifiée des deux côtés garde la version d'iCloud et Alex le sait.
- Les photos, adresses postales et champs que SYLAS ne montre pas restent dans iCloud, intacts.
- Le même code sert à tout serveur CardDAV (Fastmail, Nextcloud, Radicale) : l'adaptateur (bibliothèque tsdav) est testé contre un vrai Radicale en CI, la synchronisation contre un faux serveur en mémoire.
- Les règles « Relances » et « Anniversaire → cadeau » ne dépendent que des données du CRM.

## Alternatives écartées

- **Lecture seule** : obligerait Alex à corriger une adresse sur l'iPhone, et le CRM ne pourrait pas créer une personne rencontrée.
- **Réécrire la vCard complète depuis les champs de SYLAS** : perdrait photos, adresses et libellés Apple au premier enregistrement.
- **Ranger les données du CRM dans la vCard (champs `X-SYLAS-…`)** : les mettrait dans iCloud et sur chaque appareil ; les relations et l'historique ne tiennent pas dans une vCard.
- **Google Contacts / API People** : Alex vit dans l'écosystème Apple.
