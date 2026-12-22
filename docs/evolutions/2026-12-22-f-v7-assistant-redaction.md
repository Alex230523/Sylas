# 2026-12-22 — F — Communication V7, étape 07D (première partie) : assistant de rédaction (M10, 11.2 capacité 17)

Première partie de l'étape 07D du chantier [Communication V7](../communication/README.md) : l'assistant de
rédaction commun, branché sur la fenêtre des mails. La seconde partie (MSG9, réponse dans Messages) le réutilisera.

## Ce qui change pour Alex

- **Corrections pendant la frappe**, sans IA et sans réseau : après une courte pause, SYLAS relit les blocs modifiés
  (rien pendant une composition au clavier) et souligne : rouge pour l'orthographe, bleu pour la grammaire et la
  ponctuation, violet pour le style, orange pour la clarté, vert (pointillé) pour une amélioration facultative. Le
  bouton **« Assistant »** de la barre affiche le nombre de suggestions et ouvre la liste : catégorie en toutes
  lettres, original, remplacement, raison, « Accepter » ou « Ignorer ». Survoler ou parcourir au clavier une
  suggestion surligne son passage. Une suggestion ignorée ne revient pas tant que son passage ne change pas.
- **« Tout corriger »** applique en une fois les corrections objectives (espaces, ponctuation, mot répété, faute de
  frappe courante, deux-points en français) après un aperçu ; « Annuler la dernière action » les défait en un geste.
  Style, ton, sens et majuscules restent à décider un par un. « Corriger pendant la frappe » se désactive.
- **Sur une sélection** : un bouton « Assistant » apparaît près du passage (ou celui de la barre). Le panneau garde
  le passage surligné en lilas, le montre éditable et souligné, avec à gauche Corriger, Reformuler, Raccourcir,
  Clarifier, Changer le ton (Naturel, Professionnel, Très formel, Amical, Diplomatique, Direct, Chaleureux,
  Persuasif, Académique, Court et efficace, Moins IA), Traduire (français, anglais, néerlandais), Développer l'idée,
  En liste, En paragraphes, et Synonymes pour un seul mot ; à droite les suggestions locales du passage.
- **Avant qu'un passage parte**, le panneau dit où (Claude d'Anthropic ou un modèle local), le modèle et le coût
  maximal, et demande « Envoyer ce passage » (on peut ne plus le redemander pendant cette rédaction). Seul le
  passage choisi part ; pour les synonymes, la phrase autour du mot.
- **Avant et après** : les mots retirés et ajoutés, la remarque de l'IA, et « À vérifier » si un lien, un nombre,
  un nom ou le tutoiement a changé ; puis Remplacer, Réessayer ou Annuler. Le remplacement garde gras, italique,
  couleurs et liens des mots conservés, et entre dans « Annuler la dernière action ».
- **Jamais chez une IA** : un passage qui semble contenir un IBAN, une carte, un numéro national, un mot de passe,
  un code ou une information de santé. Clé absente, plafond atteint, hors ligne ou échec sont dits sans bloquer :
  la saisie et les corrections locales restent là. Échap ferme sans rien appliquer.
- Les citations, les tableaux, les boutons, l'objet et la signature ne passent pas par l'assistant.

## Technique

- Cœur pur `src/domains/writing/` : `language.ts`, `checks.ts`, `protect.ts`, `diff.ts` ; `assist.ts` pour les
  appels (passerelle de SYLAS, deux usages nouveaux : `synonymes` sur Haiku 5.5, `redaction` sur Sonnet 5.5, données
  « personnelles » et « de tiers » dans la politique des fournisseurs). Prompt `src/ai/prompts/writing.ts`
  (`redaction-v1`), sans outil, passage encadré.
- `compose-doc.ts` : `rewriteRange`, qui remplace le texte d'un segment en gardant le style de chaque caractère
  conservé (capacité 17 : « sans perdre styles, blocs, ordre ou liens »).
- Routes `GET /api/redaction/assistant` (destination et coût, sans texte), `POST …/synonymes`, `POST …/reecrire`
  (accord exigé, 20 demandes par minute au plus). Aucune donnée gardée, aucune migration.
- Écran : `src/components/writing/` (panneau flottant 420–480 px, rayon 14, marge 16 ; feuille en bas sur téléphone ;
  soulignements par l'API CSS Custom Highlight, sans toucher au texte), `editor-assistant.tsx` pour la fenêtre des
  mails, bouton « Assistant » dans la barre de mise en forme.
- Inventaire des zones de rédaction et des exclusions : [EDITEURS.md](../communication/EDITEURS.md).
- Tests : `writing.test.ts` (11), `writing-assistant.integration.ts` (8), `v7-redaction-assistant.spec.ts` (3).

## Limites

- Les corrections locales sont des règles écrites (espaces, ponctuation, répétitions, une liste de fautes de frappe
  courantes) : pas de dictionnaire complet ni d'accords grammaticaux sur place. Les accords passent par « Corriger »
  avec l'IA, après accord.
- « Mon style personnel » (profil appris des textes envoyés, par projet) n'existe pas encore : l'option est visible
  mais désactivée.
- Incohérences de montants entre deux passages : pas encore détectées (les jours et dates, oui).
- Une sélection ne couvre qu'un bloc à la fois (comme l'éditeur).
- Sans l'API CSS Custom Highlight (navigateur ancien), rien n'est souligné ; le compteur et la liste restent.
- Thème sombre : les couleurs des étiquettes de catégorie n'ont pas été revues.

## Ce qui reste (étape 07)

- 07D, seconde partie : réponse dans Messages (MSG9), avec ce même assistant.
