# Voyages — un budget dans une autre monnaie, au taux noté (25/12/2026)

Suite de l'atlas, sur la branche `claude/atlas-sport-sources` (même pull request que [le sport et les sources](2026-12-25-g-atlas-sport-et-sources.md) : les deux lots touchent la fiche d'un voyage).

## Ce que j'ai trouvé avant d'écrire

- Les **dépenses** reliées à un voyage viennent du compte en banque (Actual Budget) : elles sont **en euros**, déjà converties par la banque le jour de l'achat. Il n'y a rien à convertir de ce côté.
- Le **budget** d'un voyage avait une colonne monnaie (`trips.currency`), mais aucun écran ne la réglait, et tout s'affichait en euros.
- **Une erreur de mon lot 12, corrigée ici** : les statistiques étiquetaient les dépenses d'un voyage avec la monnaie de son budget et n'additionnaient que « les voyages en euros ». C'était faux : les dépenses sont toujours en euros. Aucun voyage réel n'était touché tant que tous les budgets étaient en euros.

## Ce qui change

- **Modifier le voyage** : « Monnaie du budget » (code à trois lettres). Hors euros, deux cases apparaissent : « Taux : 1 MAD vaut combien d'euros ? » et « Jour de ce taux ».
- **Budget** (fiche du voyage) : dépensé et prévu se comparent **en euros**. Le budget d'origine, le taux et son jour sont écrits dessous. **Sans taux**, la page ne compare pas et le dit : ni barre, ni dépassement.
- **Statistiques** (« Dépensé en voyage ») : toutes les dépenses s'additionnent, en euros. Chaque voyage montre son budget dans sa monnaie, « (≈ 463 €) » s'il a un taux, « sans taux » sinon.
- **Une dépense reliée à deux voyages** compte dans chacun, mais **une seule fois** dans un total (statistiques, bilan de l'année) ; la méthode dit combien sont dans ce cas. Sur la fiche, la dépense porte « aussi dans … ».
- **Mon année**, séquence Budget : mêmes règles ; le « prévu » additionne les budgets convertibles et dit combien n'ont pas de taux.
- **Carnet de voyage** : un budget hors euros est donné à Claude dans sa monnaie avec sa conversion ; un budget en euros s'écrit comme avant.

## Règles

- **Le taux est noté par Alex.** SYLAS ne va chercher aucun taux ailleurs (aucune requête vers un service de change).
- **Le taux et son jour sont gardés** avec le voyage. Sans jour donné, c'est le jour où le taux est noté ; jamais un jour à venir.
- Un budget en euros n'a pas de taux. Changer de monnaie sans redonner de taux efface l'ancien : il valait pour l'autre monnaie.
- **Remboursements** : un remboursement relié au voyage se déduit du dépensé (c'était déjà le cas ; c'est maintenant testé et écrit dans la méthode).
- L'événement dit qu'un taux a changé (`fields: ["rate"]`), jamais sa valeur.

## Comment

- Migration `202612251909_voyages_taux_de_change.sql` : colonnes `trips.fx_rate` et `trips.fx_on`. Additive ; non appliquée en production. Non accordées au rôle des proches.
- `src/domains/travel/money.ts` (pur, lu aussi par le navigateur) : conversion, part du budget, écriture des montants, total sans double compte.
- `trips.ts` : `rate` et `rateOn` dans `travel.trip.update` ; `tripSpending` rend aussi `shared`.
- Pas de nouvelle action, de route ni de dépendance.

## Ce que ce lot ne fait pas

- Aucun taux automatique (BCE ou autre) : ce serait une requête externe, à décider par Alex.
- Un seul taux par voyage, pas un taux par jour ni par dépense.
- Le prix des billets du Hall of Fame garde sa monnaie et n'entre pas dans le dépensé.
- La monnaie ne se choisit pas à la création d'un voyage ni dans un souhait (euros), seulement dans « Modifier le voyage ».
- Une dépense partagée n'est pas répartie entre ses voyages : elle compte entière dans chacun.
