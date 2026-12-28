-- 202612271828_audit_index_et_cle_primaire.sql
-- Pourquoi cette migration : l'audit du 27/12/2026 a compté 118 clés étrangères sans index et une table sans clé
-- primaire. Relu une par une, la plupart ne coûtent rien : une clé étrangère sans index ne pèse que si la ligne
-- visée est supprimée (PostgreSQL parcourt alors la table qui la référence) ou si une requête filtre sur la
-- colonne. Or un élément (`items`) ne se supprime jamais, il s'archive. On ajoute donc seulement les index qui
-- servent à quelque chose de précis :
--
-- 1. Les colonnes qui visent `message_entries`, seule grande table dont les lignes se suppriment vraiment
--    (purge d'une conversation : `DELETE FROM message_entries WHERE thread_id = …`). Sans index, chaque message
--    supprimé fait parcourir quatre tables.
-- 2. Les colonnes sur lesquelles une requête existante filtre sans index : les conversations d'une personne ou
--    d'un projet, les relations d'une fiche (fusion de contacts), les liens et participations d'une mention
--    (rattachement d'une mention à une fiche).
--
-- Index partiels (`WHERE … IS NOT NULL`) quand la colonne est le plus souvent vide : ils ne pèsent presque rien.
--
-- 3. `commitment_sources` reçoit une clé primaire technique : la table n'en avait pas (deux index uniques
--    partiels la remplaçaient pour le code), ce qui gêne les outils qui désignent une ligne par sa clé.
--
-- Migration additive, sans changement de comportement. Retour en arrière : DROP INDEX des dix index,
-- ALTER TABLE commitment_sources DROP COLUMN id.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

-- 1. Purge d'une conversation.
CREATE INDEX commitments_proof_entry ON commitments (proof_entry_id) WHERE proof_entry_id IS NOT NULL;
CREATE INDEX message_drafts_reply_to ON message_drafts (reply_to_entry) WHERE reply_to_entry IS NOT NULL;
CREATE INDEX message_sends_entry ON message_sends (entry_id) WHERE entry_id IS NOT NULL;
CREATE INDEX mail_followup_decisions_entry ON mail_followup_decisions (entry_id);

-- 2. Requêtes qui filtrent sur la colonne.
CREATE INDEX message_threads_person ON message_threads (person_id) WHERE person_id IS NOT NULL;
CREATE INDEX message_threads_context ON message_threads (context_id) WHERE context_id IS NOT NULL;
CREATE INDEX crm_relationships_person ON crm_relationships (person_item_id);
CREATE INDEX crm_links_from_mention ON crm_links (from_mention_id) WHERE from_mention_id IS NOT NULL;
CREATE INDEX crm_links_to_mention ON crm_links (to_mention_id) WHERE to_mention_id IS NOT NULL;
CREATE INDEX calendar_participants_by_mention ON calendar_participants (mention_id) WHERE mention_id IS NOT NULL;

-- 3. Clé primaire de commitment_sources.
ALTER TABLE commitment_sources ADD COLUMN id uuid NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE commitment_sources ADD PRIMARY KEY (id);
