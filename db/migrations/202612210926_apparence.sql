-- Communication V7, étape 03 (M4) : l'apparence de SYLAS, choisie par Alex dans Réglages › Apparence.
--
-- Thème (Système, Clair, Sombre), fond (fonds abstraits intégrés, ou une image personnelle), transparence
-- des surfaces (0 à 40 %, 14 % au départ : peu transparent), menu compact (rail de 72 px) ou déplié, et
-- les largeurs des colonnes redimensionnées, par format d'écran.
--
-- Une seule ligne : SYLAS n'a qu'un propriétaire (garanti par la base). Lue par la mise en page racine avant
-- le premier rendu : aucun éclair du mauvais thème. Sans ligne, les valeurs par défaut s'appliquent.
-- Migration additive ; retour en arrière : l'ancien code ignore ces tables.
CREATE TABLE appearance_settings (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  theme text NOT NULL DEFAULT 'system' CHECK (theme IN ('system', 'light', 'dark')),
  -- Fond : un fond intégré (identifiant), ou « custom » pour l'image importée.
  wallpaper text NOT NULL DEFAULT 'aurore' CHECK (wallpaper IN ('aurore', 'brume', 'uni', 'custom')),
  transparency smallint NOT NULL DEFAULT 14 CHECK (transparency BETWEEN 0 AND 40),
  rail text NOT NULL DEFAULT 'compact' CHECK (rail IN ('compact', 'expanded')),
  -- Largeurs des colonnes redimensionnées : { "<écran>@<format>": { "<poignée>": px } }.
  pane_sizes jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(pane_sizes) = 'object' AND length(pane_sizes::text) <= 4000),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TRIGGER appearance_settings_updated_at BEFORE UPDATE ON appearance_settings FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- L'image de fond importée : privée, servie par SYLAS seul, jamais chargée depuis une adresse extérieure.
-- Type vérifié sur ses octets (JPEG, PNG, WebP), taille bornée.
CREATE TABLE appearance_wallpaper (
  id boolean PRIMARY KEY DEFAULT true CHECK (id),
  mime text NOT NULL CHECK (mime IN ('image/jpeg', 'image/png', 'image/webp')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 4194304),
  -- Empreinte du contenu : l'adresse de l'image change quand elle change (cache du navigateur).
  digest text NOT NULL CHECK (digest ~ '^[0-9a-f]{16}$'),
  created_at timestamptz NOT NULL DEFAULT now()
);
