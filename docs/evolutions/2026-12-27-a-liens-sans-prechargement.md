# 2026-12-27 — A — Plus aucun lien ne précharge sa page

Alex, le 27/12 : « il faut énormément de temps pour que ça change de page, voire ça ne change pas du tout.
Inutilisable en l'état actuel. » Déjà avant le 25/12 ; recharger n'arrange rien, au contraire ; surtout après
Mails, Messages ou Aujourd'hui, et après plusieurs onglets.

## Ce qui a été trouvé

Par défaut, Next précharge chaque lien visible. Dans SYLAS, toutes les pages sont privées et calculées à la
demande : un préchargement ne ramène rien d'utile (850 octets ; la page est redemandée en entier au clic), mais
c'est une vraie requête au serveur, avec sa vérification de session et sa transaction SQL.

Mesuré sur `main` (construction de production, données de démonstration, machine de test) :

| Page        | Préchargements à l'affichage | Travail du serveur |
| ----------- | ---------------------------- | ------------------ |
| Aujourd'hui | 33                           | 0,37 s             |
| Mails       | 44                           | 0,72 s             |
| Contacts    | 50                           | 0,63 s             |
| Tâches      | 39                           | 0,60 s             |
| Messages    | 34                           | 0,44 s             |

Et cela recommence après chaque bouton (la page relue relance ses préchargements) et à chaque rechargement. Le
clic suivant passe derrière ces requêtes. Sur la machine de test, un clic fait dès l'arrivée sur une page :

| Depuis      | Avant        | Après        |
| ----------- | ------------ | ------------ |
| Aujourd'hui | 300 à 490 ms | 280 à 365 ms |
| Mails       | 290 à 470 ms | 210 à 280 ms |

Sur le Mac d'Alex, où le serveur partage la machine avec Docker et les autres services, chaque requête coûte plus
cher : les rafales s'empilent quand on passe d'un onglet à l'autre. Cela colle avec ce qu'il décrit (pages pleines
de liens, plusieurs onglets, rechargement qui aggrave). **Ce n'est pas vérifié sur son Mac** : le journal
« Pages lentes » (Réglages › Système, PR #276) dira si le serveur reste lent après cette correction.

## Ce qui change

- `src/components/link.tsx` : le lien de SYLAS, celui de Next avec `prefetch={false}` par défaut.
- Les 224 fichiers qui importaient `next/link` importent `@/components/link`. Rien d'autre ne change dans ces
  fichiers ; rien ne change à l'écran.
- ESLint refuse `next/link` ailleurs que dans ce fichier.

Un clic fait exactement ce qu'il faisait : une demande de la page, une fois.

## Tests

`tests/e2e/sans-prechargement.spec.ts` (projet `sans-prechargement`) : quatre pages affichées, menu survolé, aucune
requête de préchargement ; un clic du menu mène à sa page avec une seule demande.

## La police « Times » chez Alex (même jour)

Sa capture montre toute l'interface en police à empattements. Ce n'est pas la police du style Givre : c'est le
repli du navigateur quand la feuille des polices n'est pas arrivée. `--font-ui` valait
`var(--font-jakarta), var(--font-inter), …` : sans la feuille, les deux variables n'existent pas, toute la
déclaration devient invalide et le navigateur prend sa police par défaut. Chaque `var()` a maintenant son repli :
une feuille manquante donne la police du système, lisible et proche. Cela ne dit pas pourquoi la feuille n'est pas
arrivée : c'est le même symptôme que les pages qui ne changent pas (des requêtes lentes ou perdues entre Safari et
SYLAS), à vérifier sur le Mac (`tailscale ping`, direct ou relais).
