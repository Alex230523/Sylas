-- Un jeton de dépôt indépendant des autres raccourcis. Les identifiants opaques
-- empêchent un nouvel import même si l'extrait a été retiré depuis SYLAS.
ALTER TABLE capture_tokens DROP CONSTRAINT capture_tokens_scope_check;
ALTER TABLE capture_tokens ADD CONSTRAINT capture_tokens_scope_check
 CHECK (scope IN ('capture','assistant','documents','sante','sport','notes','streameo','homestead','messages'));
CREATE TABLE message_receipts (
 digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
 created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE shared_messages ADD COLUMN from_bridge boolean NOT NULL DEFAULT false;
