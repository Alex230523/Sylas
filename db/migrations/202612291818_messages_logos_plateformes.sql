-- 202612291818_messages_logos_plateformes.sql
-- Pourquoi cette migration : demande d'Alex du 29/12/2026 : la pastille d'une
-- conversation montre le logo de sa plateforme (WhatsApp, Slack…) au lieu de
-- deux lettres. Un logo est une marque déposée : il ne va pas dans le dépôt
-- public (ADR 0051). Il vit donc ici, une petite image par plateforme, déposée
-- par l'action `messages.logo.set`. Sans ligne, la pastille garde ses lettres.
-- Aucun accord au rôle des proches : cette table reste à Alex.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué (ni le renommer une fois sur main).

CREATE TABLE message_platform_logos (
  -- La clé de la pastille : le nom du canal en minuscules, sans espace.
  platform text PRIMARY KEY CHECK (platform IN ('whatsapp', 'linkedin', 'messenger', 'instagram', 'slack', 'imessage', 'telegram', 'signal')),
  content_type text NOT NULL CHECK (content_type IN ('image/png', 'image/jpeg', 'image/webp')),
  -- Une pastille fait 18 px : 48 Ko suffisent largement.
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 49152),
  updated_at timestamptz NOT NULL DEFAULT now()
);
