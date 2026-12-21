# 2026-12-21 — C — Communication V7, étape 02B : identités et liens du carnet

Étape 02 du chantier Communication V7, partie Contacts (C1, C7, C8, modèle temporel de C10–C12, M5, M8). La partie
Messages (conversations durables) est dans une pull request à part.

Migration `202612210811_identites_contacts`, additive et idempotente (catalogues et reprises en `ON CONFLICT DO
NOTHING`, rejoués deux fois dans les tests) :

- **Types de relation** (`crm_relation_types`) : 49 types en neuf familles (dont la famille orientée parent ↔ enfant,
  grand-parent ↔ petit-enfant, oncle ou tante ↔ neveu ou nièce) ; types personnalisés, retirés seulement après
  réaffectation de leurs usages ; les types de départ restent.
- **Rôles pour Alex par projet** (`crm_person_roles`) : projets existants seulement (une catégorie personnelle est
  refusée), ou hors projet ; datés ; terminés sans être supprimés.
- **Liens orientés** (`crm_links`) : un enregistrement lu dans les deux sens, plusieurs contextes et périodes par
  paire, filiation sans boucle, suggestion d'une IA toujours « à valider », écartée sans retour ; anciens liens non
  orientés lus tels quels. **Mentions** (`crm_mentions`) : « mère de Camille », hors iCloud et hors annuaire,
  rattachées plus tard avec leurs liens.
- **Identités** (`crm_identities`) sur 13 plateformes ; résolution d'un correspondant par adresse exacte, numéro
  normalisé ou identité de plateforme, plusieurs candidats → choix d'Alex, jamais par le nom.
- **Affiliations** datées (`crm_affiliations`, reprises depuis le champ Organisation) ; **organisations suivies** =
  reliées explicitement à un projet (`crm_organization_projects`) ; liens entre organisations avec justificatif.
- **Participants d'un événement** (`calendar_participants`), occurrence par occurrence : invitation, présence et
  rencontre distinctes ; une rencontre suppose « sur place ».
- **22 catégories** (`communication_categories`, `mail_categories`), reprise des quatre vues existantes.

18 actions (`src/actions/identities.ts`) : une IA propose, Alex valide ; valider une suggestion, retirer, rattacher
une mention et confirmer une rencontre restent à Alex seul. La fusion de deux fiches fait suivre toutes les nouvelles
références (et l'annulation les rend). Rien ne part vers iCloud ni chez un fournisseur.

Écrans : étapes 04 (fiche, annuaire, organisations, menu des catégories) et 06 (participants, activité).
