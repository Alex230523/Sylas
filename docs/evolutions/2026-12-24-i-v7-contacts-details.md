# 2026-12-24 — I — Communication V7, étape 14A : le reste de la fiche d'une personne

Fin de C4 et statistiques de relation de M8 ([recette V7](../communication/RECETTE.md)).

## Ce qui change pour Alex

- **Fiche › Détails** : surnom, enfants, langues et niveau, fuseau horaire, loisirs, tailles, véhicule, diplômes, première rencontre…
  Seuls les champs remplis se montrent ; l'aperçu les reprend dans « À savoir ».
- **Profils** : 13 plateformes, plusieurs comptes possibles.
- **Privé** : notes et comptes bancaires, chiffrés et repliés. L'IBAN reste masqué ; tu l'affiches, le copies ou en fais un QR de
  virement. SYLAS ne paie rien.
- **Fiche › Organisations** : ajouter un poste actuel ou passé, terminer un poste.
- **Fiche › Relation › Repères** : mails, messages, appels notés, rencontres, dernier contact, réponses en attente.

## Choix

- La rubrique privée demande une connexion récente et ne met rien dans la page avant son ouverture. Chaque IBAN affiché, copié
  ou modifié laisse une trace au journal d'audit, sans la valeur. Il se remasque après une minute ou au changement d'onglet.
- Le QR suit le format européen (EPC069-12) : euros et espace SEPA seulement, dessiné dans le navigateur, après un écran de contrôle.
- Un profil n'est un lien que vers le site de sa plateforme ; sinon la valeur s'affiche telle quelle.
- Un rendez-vous passé non confirmé n'est pas compté comme un contact. Les conversations privées, exclues ou de groupe ne le sont
  jamais, et l'écran le dit. Aucun niveau d'amitié n'est déduit.

## Technique

- Migration `202612242009_contacts_details_prives.sql` : deux tables, rien de modifié.
- Actions `crm.fact.*`, `crm.private.*`, `crm.affiliation.declare`, fermées aux agents. Aucune dépendance.
- Tests : `contacts-details.test.ts`, `contacts-details.integration.ts`, `v7-contacts-details.spec.ts`.

## Ce qui reste

- La photo d'une personne ; relier un compte à une opération de Finances ; relier un proche noté ici à sa fiche.
- Le QR n'a pas été scanné avec une vraie application bancaire.
