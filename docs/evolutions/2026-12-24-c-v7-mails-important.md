# 2026-12-24 — C — Communication V7, étape 11B : suggestions « Important »

Suite de l'[étape 11A](2026-12-24-b-v7-mails-regles.md) (V7 M5).

## Ce qui change pour Alex

- La vue **Important** commence par « À valider » : les mails que SYLAS suggère, chacun avec son motif. Le même bandeau est en
  haut du fil ouvert. **Valider** pose l'étoile (annulable 20 secondes) ; **Ignorer** écarte la suggestion, « Annuler » la remet.
- Une suggestion demande une de ces trois choses : un mail jugé critique par le tri ; une échéance dans les trois jours ; un
  contact qui compte **et** qui attend quelque chose. Un contact compte s'il est en favori, très proche, ou s'il a un rôle dans
  le projet du mail. Être dans le carnet ne suffit pas.
- Rien n'entre dans Important, ni dans son nombre, sans étoile ou validation.
- Ignorer, ou retirer une étoile (ici, dans Gmail ou dans Outlook), vaut pour le fil : la même suggestion ne revient pas. Un
  motif nouveau, comme une autre échéance, peut en faire une autre.
- Aujourd'hui › À traiter : à motifs égaux, le mail d'un contact qui compte passe devant, et la ligne dit pourquoi.

## Technique

- Migration additive `202612241017_mails_important_suggestions.sql` : `mail_important_dismissals` (clés de motifs, sans contenu).
- Aucun appel à l'IA de plus : les règles relisent le tri déjà fait et le carnet. Action `mail.important.ignore`, interdite aux
  agents ; route `/api/mails/important/ignorer`.
- Tests : `mail-important-rules.test.ts` (3), `mails-important.integration.ts` (4), `v7-mails-important.spec.ts` (3).

## Ce qui reste

- Le tri par l'IA doit être actif pour « critique », « attend ta réponse » et les échéances ; sans lui, peu de suggestions.
- Seuls les mails des 30 derniers jours encore en boîte de réception sont proposés, 20 au plus.
- Non vérifié sur de vrais mails : les seuils sont à ajuster à l'usage.
