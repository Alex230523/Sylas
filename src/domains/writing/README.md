# `src/domains/writing` — assistant de rédaction (Communication V7, M10)

Le cœur de l'assistant commun à toutes les zones de rédaction de SYLAS : ce qui se calcule sur place (langue,
corrections, éléments protégés, différences) et ce qui se demande à une IA, passage par passage, après l'accord
d'Alex. L'écran est dans `src/components/writing/` ; la fenêtre des mails le branche par
`src/components/mail/composer/editor-assistant.tsx`. Inventaire des zones : [EDITEURS.md](../../../docs/communication/EDITEURS.md).

| Fichier           | Rôle                                                                                                                                                                                                                                                               | Pur |
| ----------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --- |
| `language.ts`     | Français, anglais, néerlandais : détection par les mots outils, choix d'Alex prioritaire, français par défaut                                                                                                                                                      | oui |
| `checks.ts`       | Corrections locales, sans IA : espaces et ponctuation, mot répété, fautes de frappe courantes, majuscule, répétition proche, phrase longue, formule lourde, jour et date incompatibles ; catégorie, raison, « objective » ou non ; repère d'une suggestion ignorée | oui |
| `protect.ts`      | Ce que l'assistant ne touche pas (liens, adresses, nombres, codes, mentions), ce qui ne part chez aucune IA (donnée privée, santé), et ce qu'une réécriture a changé de protégé (liens, nombres, noms, tutoiement)                                                 | oui |
| `diff.ts`         | Différences mot à mot (« avant et après »)                                                                                                                                                                                                                         | oui |
| `assist.ts`       | Synonymes et réécriture par la passerelle de SYLAS (`synonymes` : Haiku ; `redaction` : Sonnet) : destination et coût maximal avant l'accord, accord exigé, passage sensible refusé, rien de gardé                                                                 | non |
| `style-traits.ts` | 13A : les traits d'un style (listes fermées), leur relevé dans des textes, leur description et la consigne donnée à l'IA                                                                                                                                           | oui |
| `style.ts`        | 13A : profils par projet et relation (`writing_styles`) : relevé avec accord, correction, suspension, effacement, profil proposé                                                                                                                                   | non |

## Règles

- Seul le passage choisi part (pour les synonymes : la phrase autour du mot, 300 caractères au plus), jamais tout
  l'échange, ni le mail cité, ni la signature. Il est encadré comme une donnée (`untrusted`) et l'IA n'a aucun outil.
- Rien ne part sans `consent: true` ; l'écran montre d'abord le fournisseur, le modèle et le coût maximal.
- Rien n'est appliqué par le serveur : il rend une proposition, l'écran montre l'avant et l'après, Alex remplace.
- Les corrections locales ne touchent jamais un lien, une adresse, un nombre, une date ou un code ; seules les
  corrections « objectives » entrent dans « Tout corriger ».
- Aucun texte dans les journaux : la passerelle garde l'usage, le modèle, les jetons et le coût.
- Style personnel : relevé sur place, sans IA, dans les seuls mails **envoyés** du même projet et de la même relation ;
  citations, signatures, transferts et passages sensibles écartés. Seuls des choix de listes fermées sont gardés, jamais
  une phrase ni un nom : rien d'un projet ne peut donc ressortir dans un autre. Un choix corrigé par Alex l'emporte sur le relevé.
