# 30 décembre 2026 (a) — « Ce qui n'est pas passé » : tout ce qui a échoué au même endroit, avec sa relance

Demande d'Alex : « Comment faire si certaines automatisations échouent et je veux quand même envoyer les données ? Possible boutons, et ça se connecte avec toutes les dernières données possiblement ratées ? » Maquette validée : « À valider · Courses gardées et relances », point 3.

## Ce qui change

- **Connecteurs : un bloc « Ce qui n'est pas passé »** en haut de la page, seulement quand quelque chose a échoué. Une ligne par source, la dernière réussite, ce qui s'est passé, et le geste :
  - **un connecteur que SYLAS va chercher** (banques par Actual, mails, agenda, contacts…) en échec : **« Relancer »**. La demande est déposée, le worker la traite dans la minute et reprend à son curseur : rien n'est doublé, rien n'est sauté. **« Tout relancer »** le fait pour tous d'un coup ;
  - **un connecteur à réautoriser** : relancer ne sert à rien, la ligne mène à l'autorisation ;
  - **les messages du Mac** (relève en retard, arrêtée, ou un compte déconnecté) : c'est le Mac qui envoie. La relève reprend seule où elle s'était arrêtée ; la ligne mène à Réglages › Messages ;
  - **Apple Santé** (rien reçu depuis plus de 36 heures) : c'est l'iPhone qui envoie. La ligne mène au geste (« Exporter maintenant » sur les jours qui manquent).
- **Aujourd'hui › « À savoir »** : une seule ligne « À relancer » quand un connecteur est en échec ou qu'Apple Santé n'envoie plus, qui mène au bloc.

## Écart par rapport à la maquette

La maquette montrait un bouton « Demander un rattrapage » pour les messages du Mac. Vérifié dans le code : la relève passe toutes les deux minutes et reprend d'elle-même là où elle s'était arrêtée (état « rattrapage en cours »). Un bouton n'ajouterait rien ; et quand elle est arrêtée, SYLAS ne peut pas réveiller le Mac. La ligne dit donc ce qui se passe et mène à l'état de la relève, sans bouton qui ferait semblant.

## Technique

- `src/connectors/missed.ts` : `missedFrom` (pur), `listMissed`, `requestFailedSyncs`.
- Route `POST /api/connectors/relancer` (même porte que « Synchroniser maintenant » ; chaque demande est notée à l'audit).
- Aujourd'hui : une lecture de plus (le dernier envoi d'Apple Santé, une ligne) ; la relève du Mac n'y est pas relue pour ne pas alourdir la page.
- Aucune migration, aucune dépendance nouvelle.

## Limites connues

- La ligne d'Aujourd'hui ne compte pas la relève du Mac (visible dans Messages et dans Connecteurs).
- Après « Relancer », la ligne reste affichée jusqu'à ce que le worker ait réussi ; elle dit « Relance demandée » entre-temps.
- Le seuil d'Apple Santé (36 heures) n'est pas réglable.

## Vérifié

- Unitaires : `tests/unit/pas-passe.test.ts`.
- Bout en bout : `tests/e2e/socle.spec.ts`, « ce qui n'est pas passé… ».
