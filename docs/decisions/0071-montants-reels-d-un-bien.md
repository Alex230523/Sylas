# 0071 — Biens immobiliers : montants réels et loyer qui ne se voit pas

- **Date** : 2026-12-27
- **Statut** : Acceptée (réponses d'Alex du 27 décembre 2026 : montants « d'Actual et saisie à la main » ; rappel « loyer non reçu »)
- **Lot** : hors lot, suite des ADR [0068](0068-biens-immobiliers.md) à [0070](0070-problemes-et-travaux-d-un-bien.md)

## Contexte

Jusqu'ici, ce qu'un bien rapporte venait de ce qu'Alex avait noté (baux, charges). Il veut aussi voir ce qui a **vraiment** été reçu et payé, sans ressaisir ce qu'Actual connaît déjà, et savoir quand un loyer attendu n'est pas arrivé.

## Décision

- **Un mouvement d'un bien vient de quatre sources**, lues ensemble à l'affichage, jamais recopiées :
  1. une transaction d'Actual **reliée** au bien par un lien universel (quel que soit son libellé) ;
  2. une transaction reliée à un **problème** du bien (la facture du plombier) ;
  3. une transaction désignée par une **règle** du bien : « le libellé contient ce texte », sans tenir compte des majuscules ni des accents, pour les entrées, les sorties ou les deux ;
  4. un mouvement **saisi à la main**, pour ce qu'Actual ne voit pas (liquide, compte non suivi).
- **Une transaction ne compte qu'une fois par bien** : le lien l'emporte sur le problème, qui l'emporte sur la règle.
- **Une règle n'écrit rien** : ni dans Actual, ni sur les transactions. La retirer défait tout son effet. Elle vaut pour le passé et l'avenir.
- **SYLAS n'écrit jamais dans Actual pour un bien** : il lit les transactions déjà synchronisées ([ADR 0026](0026-finances-actual-budget.md)).
- **Le panneau « Encaissé et payé »** montre le reçu, le payé et le net réel de l'année civile, et le net de l'année précédente. Il vit à côté des chiffres « sur une année » (baux et charges notés) : l'un dit ce qui est prévu, l'autre ce qui s'est passé. Ils ne sont pas mélangés.
- **Loyer qui ne se voit pas** : pour le mois en cours et les deux précédents, chaque bail qui courait le jour du paiement (le jour noté, sinon le 1er) doit son loyer ; cinq jours après, SYLAS compare la somme due aux entrées du mois sur le bien. S'il manque quelque chose, il le dit, avec ce qui a été vu.
  - La question ne se pose que si le bien est **suivi** : une règle existe, ou une entrée a déjà été vue dans les six derniers mois. Sinon tout bien sans transaction rattachée serait « impayé ».
  - Les entrées comptent pour tout le bien, pas bail par bail : un virement ne dit pas quel bail il paie.
  - **Ce n'est pas un constat d'impayé** : le loyer a pu arriver sur un compte que SYLAS ne lit pas. L'écran pose la question et propose de rattacher ou de saisir.
- **Confidentialité** : l'événement dit qu'un mouvement ou une règle a changé et le type de bien, jamais un libellé ni un montant. Une IA saisit un mouvement ou une règle sur validation.

## Conséquences

- Une règle trop large (trois lettres courantes) compte des transactions sans rapport : l'écran montre chaque transaction comptée et sa source.
- Une même transaction peut compter pour deux biens si deux règles la désignent.
- Le loyer comparé est le loyer seul : des charges payées avec lui font un reçu plus grand, jamais un manque.
- Les mensualités du prêt et les réparations ne sont comptées que si leur transaction est rattachée.

## Alternatives écartées

- **Une catégorie d'Actual par bien** : obligerait Alex à refaire son plan de catégories, et SYLAS à écrire dans Actual.
- **Deviner le bien d'une transaction par une IA** : le libellé bancaire est un contenu externe ; une règle écrite par Alex est sûre et se lit.
- **Créer une tâche à chaque loyer manquant** : un faux manque (compte non lu) remplirait Tâches ; le rappel sur Aujourd'hui vient à l'étape suivante.
