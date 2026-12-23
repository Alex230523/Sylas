# Préparer un rendez-vous (`src/domains/meetings`)

Communication V7, étape 10C (C12). `prepare.ts` réunit, pour **une occurrence** d'un événement, ce que d'autres modules savent
déjà : participants et leur réponse, fonction, organisation, échanges utiles avec leur source, dernière rencontre confirmée,
tâches, engagements ouverts des deux côtés, documents reliés.

- Lu à l'ouverture, jamais gardé : pas de synthèse d'une relation. Seul l'objectif écrit par Alex est enregistré
  (`calendar_preparations`), pour cette occurrence.
- Rien n'est envoyé : ni l'événement, ni le calendrier, ni les invités ne changent. Aucune IA.
- Papiers d'identité, santé et documents au titre chiffré : ni cités ni comptés.
- Ce qui manque est dit (invité sans fiche, module éteint, relève en retard).
