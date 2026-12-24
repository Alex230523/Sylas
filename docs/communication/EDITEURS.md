# Zones de rédaction de SYLAS et assistant (Communication V7, M10)

Le cahier demande de déployer l'assistant de rédaction dans toutes les zones de rédaction, **hors données
sensibles**, et d'inventorier ce qui en est exclu. État au 22/12/2026 (étape 07D).

## Branché

| Zone                                   | Fichier                                     | Ce qui passe par l'assistant                                                                                                |
| -------------------------------------- | ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Fenêtre de rédaction des mails (corps) | `components/mail/composer/block-editor.tsx` | Paragraphes, titres, listes, encadrés. Corrections pendant la frappe, sélection, barre.                                     |
| Réponse dans Messages (MSG9)           | `components/messages/message-composer.tsx`  | Le brouillon entier ou la sélection (`components/writing/text-assistant.tsx`) ; pas de soulignement dans un champ de texte. |

## À brancher (même composant, `components/writing/`)

| Zone                                                                                               | Fichier                                                          | Quand                           |
| -------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- | ------------------------------- |
| Message proposé (CRM, Aujourd'hui)                                                                 | `components/crm/person-actions.tsx`, `today/prepare-message.tsx` | sur demande                     |
| Tâches, projets, notes, journal, voyages, Hall of Fame, inventaire, homestead, événements d'agenda | les formulaires de ces modules                                   | une zone à la fois, sur demande |

## Exclu, et pourquoi

| Zone ou champ                                                                 | Raison                                                                        |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| Santé (`components/health/*`), sport (`components/sport/*`)                   | Données de santé et de sport : jamais chez une IA, même pour corriger.        |
| Citation du mail d'origine, blocs « citation », mail transféré                | Contenu reçu ou cité : on ne le modifie pas.                                  |
| Signature (`composer-signature.tsx`, `settings/mail-signatures.tsx`)          | Texte et mise en forme enregistrés par Alex, gardés tels quels (11.3).        |
| Boutons (libellé, adresse), tableaux, objet, destinataires                    | Champs structurés ou techniques ; adresses jamais réécrites.                  |
| Mots de passe, codes, jetons, clés, montants structurés (finances, documents) | Champs techniques ou sensibles.                                               |
| Chat avec SYLAS (`assistant/chat.tsx`), zone « Déposer », barre de capture    | Ce sont déjà des demandes adressées à SYLAS, pas des textes envoyés à autrui. |

Même dans une zone branchée, un passage qui semble contenir un IBAN, une carte, un numéro national, un mot de
passe, un code ou une information de santé ne part chez aucune IA (`domains/writing/protect.ts`) ; les corrections
locales restent disponibles.
