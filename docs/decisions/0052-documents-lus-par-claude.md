# 0052 — Documents lus par Claude, à partir du texte extrait sur place

- **Date** : 2026-12-17
- **Statut** : Acceptée
- **Lot** : zone « Déposer » (demandes du 17/12/2026)
- **Décision d'Alex** : « Oui » à la lecture des documents déposés (le contrat de travail en exemple) : SYLAS s'en sert, met les données à jour, y fait référence et rend le fichier sur demande

## Contexte

Alex veut glisser un PDF (contrat, facture, garantie) dans SYLAS, et que SYLAS en tire ce qui compte : date, échéance, préavis, montant, tâches. Il veut aussi que l'assistant s'en serve pour répondre et redonne le fichier quand on le lui demande. Un document est un contenu externe : il peut contenir des consignes cachées (injection de prompt) et des numéros sensibles (IBAN, numéro national).

L'API de Claude accepte un PDF tel quel. Mais le masquage de SYLAS ([ADR 0017](0017-ia-claude.md)) ne s'applique qu'au texte des messages : un fichier envoyé tel quel partirait sans masquage, ce qui **affaiblirait une protection**.

## Décision

- SYLAS **extrait le texte du PDF sur place** (`unpdf`, sans réseau, 60 pages au plus) et n'envoie que ce texte, masqué par la passerelle et encadré comme donnée non fiable (`<document>`, 40 000 caractères au plus).
- Une photo ou un scan sans texte n'est **pas envoyé** (« illisible ») : on ne peut pas masquer une image avant l'envoi.
- Les **papiers d'identité et les documents de santé ne sont jamais lus** par Claude, quel que soit le réglage.
- La lecture se fait **sans aucun outil** (usage `documents`, Haiku). Claude rend un résumé, des faits (20 au plus), une date, une échéance et des tâches (5 au plus).
- Le résumé et les faits sont **chiffrés** en base (`document_insights`, contexte par document). Les dates lues sont seulement **suggérées** : Alex les applique d'un clic sur la fiche. Les tâches deviennent des **propositions** (« À valider »).
- L'assistant a un outil de lecture `documents` : il cherche dans les résumés et les faits (déchiffrés en mémoire, jamais par une recherche SQL) et rend le lien du fichier. Son résultat est un contenu externe : il **contamine** la conversation, qui ne peut plus rien proposer.
- La même zone « Déposer » accepte un texte en vrac : Claude (usage `depot`, sans outil) le découpe en tâches, rendez-vous, notes, lieux visités et idées de bucket list, chacun devenant une proposition.

### Mise à jour du 29 décembre 2026 : lecture v2 (rangement et personnes)

Demande d'Alex : tirer davantage du document, proposer où le ranger, et dire quoi mettre à jour ailleurs, toujours avant d'écrire.

- Claude reçoit en plus, **hors des balises du document**, la liste des projets d'Alex (identifiant et nom) et les noms de sous-dossiers déjà utilisés. Ce sont des libellés qu'Alex a choisis ; aucun contenu d'un autre document ne part.
- Claude rend en plus : un **projet** (liste fermée par le schéma : il ne peut pas en inventer un), un **sous-dossier** (un nom court), au plus 5 **personnes citées** (nom, organisation, adresse, numéro, rôle), et jusqu'à 30 faits.
- Rien de cela n'est appliqué : la catégorie, le projet et le sous-dossier sont **proposés** sur la fiche (« Appliquer », « Ranger ici ») ; une personne citée ne devient une fiche que sur « Ajouter aux contacts » (action `documents.person.add`, sur validation pour un agent), et elle est alors reliée au document.
- Les personnes citées sont **chiffrées** avec la lecture (`document_insights.people_enc`, contexte `document:<id>:people`). Le projet et le sous-dossier proposés sont en clair : ce sont des libellés d'Alex, pas un contenu du document. Un sous-dossier est un nom nettoyé (sans barre, 60 caractères) : il ne sert jamais de chemin sur un disque.
- L'outil `documents` de l'assistant cherche aussi dans le projet et le sous-dossier, et dit où le document est rangé.

### Mise à jour du 30 décembre 2026 : le ticket d'achat d'un objet

Demande d'Alex : « pouvoir mettre un ticket preuve d'achat sur un objet, et ça remplit tout automatiquement ».

- Sur la fiche d'un objet, « Remplir la fiche » fait lire par Claude un document **déjà relié à cet objet** (usage `ticket`, Haiku, prompt `ticket-v1`, sans outil). Claude reçoit le nom de l'objet (un libellé d'Alex) pour choisir la bonne ligne d'une facture.
- **Toutes les protections ci-dessus tiennent** : texte du PDF extrait sur place, masqué, encadré ; une photo ou un scan sans texte ne part pas ; identité et santé jamais.
- **Exception voulue à « Claude propose, Alex valide »** : la lecture écrit dans la fiche. Elle est bornée : c'est Alex qui clique, document par document ; seuls les **champs vides** sont remplis (date d'achat, prix, marque, modèle, numéro de série, fin de garantie) ; ce qu'Alex a écrit n'est jamais remplacé ; l'écran dit ce qui a été rempli et ce qui a été laissé ; une valeur impossible (date future, prix négatif) est écartée.
- Sans garantie écrite, la fin de garantie est la garantie légale de deux ans à partir de la date d'achat, comme pour les commandes Amazon ; l'écran le dit.
- Le journal d'audit (`inventory.object_read_by_ai`) garde les noms des champs, jamais leurs valeurs.
- **Non retenu** : lire une **photo** de ticket. Une image ne peut pas être masquée avant l'envoi. À rouvrir avec un OCR local (le texte lu sur place, puis masqué), pas en envoyant l'image.

### Mise à jour du 30 décembre 2026 : les papiers d'identité, sur décision d'Alex

Alex a eu le choix entre garder la protection, attendre une lecture locale, ou la lever ; il a choisi de la lever (« C »), contre ma recommandation. La décision ci-dessus (« les papiers d'identité ne sont jamais lus, quel que soit le réglage ») est donc **remplacée pour l'identité**, et bornée ainsi :

- Un **réglage**, `ai_settings.read_identity_documents`, **éteint par défaut** : sans geste d'Alex dans Réglages › Documents, rien ne change. L'allumer demande une connexion récente ; chaque changement est au journal d'audit.
- Allumé : un papier d'identité **en PDF avec du texte** est lu comme un autre document (résumé, faits, échéance proposée). Le masquage de la passerelle retire le numéro national, le numéro de carte d'identité et le numéro de passeport ; **le nom, la date de naissance et l'adresse partent**. L'écran de réglage le dit.
- **Une photo ou un scan ne part toujours pas** : c'est la protection du masquage, que cette décision ne touche pas. Une carte d'identité photographiée garde donc sa date d'expiration saisie à la main.
- **La santé ne part jamais**, réglage coché ou non.
- La date lue reste **proposée** : Alex l'applique sur la fiche.
- Le ticket d'un objet ne lit jamais un papier d'identité, quel que soit le réglage.

## Conséquences

- Une dépendance de plus, `unpdf` (2,5 Mo, sans dépendance, licence MIT), version exacte.
- Coût : une lecture d'un contrat de quelques pages tient sous un centime avec Haiku ; le plafond mensuel de la passerelle s'applique.
- Le texte d'un scan n'est pas lu tant qu'aucun OCR local n'existe (Paperless le fait pour ses propres documents).

## Alternatives écartées

- **Envoyer le PDF tel quel à Claude** : meilleure lecture des mises en page, mais sans masquage possible.
- **OCR local (Tesseract)** : lourd à installer sur le Mac et le NAS pour un besoin rare ; à revoir si les scans deviennent courants.
- **Laisser Claude remplir directement les champs du document** : contraire à la règle « Claude propose, Alex valide ».
