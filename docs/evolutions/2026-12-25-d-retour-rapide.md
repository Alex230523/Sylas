# 2026-12-25 — D — Revenir sur une page récente sans attendre

Première suite de l'audit de vitesse du 25/12/2026. Demande d'Alex : aller plus vite **sans changer la forme**.

## Ce qui change

`staleTimes.dynamic: 30` dans `next.config.ts` : une page vue il y a moins de trente secondes se rouvre sans
aller-retour avec le serveur (avant : chaque clic refaisait toute la page, même pour revenir d'où l'on vient). Une
écriture suivie de `router.refresh()` vide ce cache. Rien ne change à l'écran.

## À savoir

Une page qui écrit **sans** `router.refresh()` peut montrer, pendant trente secondes au plus, l'ancienne version
d'une **autre** page déjà vue. Une nouvelle écriture se termine donc par `router.refresh()`.

## Essayé et retiré : l'écran d'attente des pages (`loading.tsx`)

L'audit le proposait pour qu'un clic réagisse tout de suite. Mesuré avant de le garder, sur quatre pages, douze
chargements complets chacune (titre de la page visible, médiane) :

| Page        | Sans écran d'attente | Avec   |
| ----------- | -------------------- | ------ |
| Courses     | 124 ms               | 205 ms |
| Agenda      | 148 ms               | 244 ms |
| Tâches      | 165 ms               | 230 ms |
| Aujourd'hui | 237 ms               | 237 ms |

Le serveur répond déjà vite : l'écran d'attente fait partir la coquille d'abord et React regroupe ensuite
l'affichage du contenu, ce qui **retarde** les chargements complets. Deux effets de bord en plus : une fiche
introuvable répond 200 au lieu de 404, et le contenu est parfois encore caché quand la page se dit chargée (une
vingtaine de pour cent des chargements, vu par un test du fil d'Aujourd'hui). À retenir si l'idée revient : il faut
aussi `(owner)/@modal/loading.tsx`, sinon l'emplacement des fenêtres retient tout le changement de page.

La vraie réponse à un clic lent est une page rapide : suites 2 à 4 de l'audit (requêtes du menu en double, fenêtre
de rédaction chargée partout, Aujourd'hui par blocs, listes longues).

## Tests

`tests/e2e/retour-rapide.spec.ts` (projet `retour-rapide`) : retour sur une page vue à l'instant sans demande au
serveur ; après un ajout aux courses, le mode magasin déjà vu montre le nouvel article.
