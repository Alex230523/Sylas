# Mails — les vieux mails ne font plus de bruit (27/12/2026)

Demande d'Alex : « Dans Aujourd'hui j'ai parfois des mails spam à 650 jours, ça fait du bruit pour rien. » Branche `claude/mails-anciens`.

## Ce qui se passait

- Aucune limite d'âge : un mail de la boîte de réception jamais marqué « traité » restait candidat pour toujours.
- Une échéance dépassée faisait passer devant sans fin, même deux ans après.
- À motifs égaux, le plus ancien passait devant.
- Un envoi automatique pouvait « attendre une réponse ».
- Le tri par l'IA n'avait aucune limite d'âge pour un mail resté en attente.

## Ce qui change

1. **Limite d'âge, 250 jours par défaut.** Passé cet âge (en jours de Bruxelles), un mail n'entre plus dans « À traiter » d'Aujourd'hui ni dans la préparation d'un rendez-vous. Il reste dans Mails, où rien ne change. Aujourd'hui dit combien de mails la limite écarte (« 3 mails de plus de 250 jours ne sont pas montrés »), avec un lien vers le réglage : une vraie vieille facture ne disparaît pas en silence.
2. **Réglages › Mails › Mails anciens** : la limite se règle, de 30 à 3 650 jours.
3. **L'ordre de « À traiter »** :
   - une échéance dépassée depuis plus de 30 jours n'est plus un motif et ne fait plus passer devant (les autres motifs du mail restent) ;
   - à égalité, le plus récent passe devant ;
   - un envoi automatique ou en masse n'« attend » plus de réponse.
4. **Tri par l'IA** : un mail encore en attente de tri et plus vieux que la limite est écarté sans appel, avec la raison (« reçu il y a plus de 250 jours »).
5. **Ménage** (même panneau) : « Marquer traités les N mails de plus de 250 jours », après confirmation. Dans SYLAS seulement : rien n'est archivé ni supprimé, rien ne part chez Gmail ni Outlook. « Annuler ce ménage » remet à traiter les mails de ce ménage, et eux seuls.

## Ajouté le même jour : l'ordre suit ce qui compte (second commit)

Alex a demandé ce qu'on pouvait encore faire pour les priorités ; sur cinq pistes, il a dit oui aux deux recommandées.

6. **Les motifs devinés sans le tri ne valent que pour un mail récent.** « Rendez-vous » (un mot de l'objet comme « invitation » ou « réunion », ou une invitation jointe) et « document » (un PDF joint à un mail non lu) ne s'appuient pas sur le tri par l'IA. Ils ne comptent plus que pour un mail de **moins de 30 jours**, ou d'une **conversation où Alex a déjà écrit**. C'étaient eux qui faisaient remonter de vieux mails jamais triés. Un motif relevé par le tri (réponse, action, facture, échéance) vaut toujours à tout âge sous la limite.
7. **Un mail qui traîne descend.** Rien pendant deux semaines, puis 2 points de moins par semaine entamée, **20 au plus** (atteints vers trois mois). Repères : une réponse attendue vaut 30, une action 15, un document 5. Une réponse attendue ancienne reste donc devant un simple document d'hier, mais passe sous une action ou une facture fraîches. Le mail n'est jamais caché pour autant, et une échéance d'aujourd'hui ou dépassée depuis peu (+100) passe toujours devant.

« Pourquoi cet ordre ? », sous la liste d'Aujourd'hui, le dit.

Non retenu pour l'instant (pistes 3 à 5) : apprendre des gestes d'Alex (expéditeurs toujours marqués traités sans lecture), peser l'expéditeur connu, graduer les échéances à venir.

## Écart avec ce qui avait été annoncé à Alex

J'avais écrit : « un envoi en masse ne peut plus remonter que s'il est marqué important ». En lisant le code : un mail est « en masse » dès qu'il est envoyé automatiquement (en-têtes `Precedence` ou `Auto-Submitted`), ce qui est le cas de beaucoup de vraies factures et de rappels d'échéance. Les écarter tous aurait caché de vrais mails. **Retenu** : un envoi automatique ne peut plus avoir le motif « réponse attendue » ; ses motifs « facture », « échéance » et « action », relevés par le tri, restent.

## Règles

- La limite vaut pour ce que SYLAS propose et trie, pas pour ce qu'il garde : aucun mail n'est supprimé, déplacé ni caché dans Mails.
- Le ménage ne touche que les mails de la boîte de réception, jamais traités, plus vieux que la limite. Un mail archivé, retiré ou déjà traité n'est pas touché.
- L'annulation repose sur l'instant exact écrit par le ménage dans `mail_messages.handled_at` : un mail qu'Alex a traité lui-même n'est jamais remis à traiter.
- Événement `mail.old_mails_changed` (`limit`, `cleaned`, `restored`) et journal d'audit pour le ménage : une limite et un nombre, jamais un objet ni un expéditeur.
- Couche d'actions : `mail.old.limit.set`, `mail.old.clean`, `mail.old.restore` — validation d'Alex quand une IA les propose.

## Comment

- Migration `202612271142_mails_anciens.sql` : tables `mail_age_settings` (une ligne) et `mail_old_cleanups`. **À appliquer par Alex au déploiement.** Sans ligne de réglage, 250 jours.
- `src/domains/mail/old-mails.ts` : limite, compte, ménage, annulation. `attention.ts` : limite, échéances, ordre, `oldMailsNotShown`. `triage.ts` : mails en attente trop vieux écartés.
- Route `PUT | POST | DELETE /api/mails/anciens`. Aucune dépendance nouvelle.

## Ce que ce lot ne fait pas

- La limite ne s'applique pas à la vue « À traiter » de Mails ni à ses compteurs : seulement à Aujourd'hui, à la préparation d'un rendez-vous et au tri.
- Un spam récent classé « action » ou « facture » par le tri remonte encore : la limite d'âge n'y peut rien.
- Pas de ménage automatique ; pas d'annulation d'un ménage plus ancien que le dernier.
- Le ménage n'archive rien chez le fournisseur.
