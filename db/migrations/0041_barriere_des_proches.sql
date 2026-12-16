-- 0041_barriere_des_proches.sql
-- Pourquoi cette migration : la seconde barrière de l'ADR 0046 (lot 16).
-- Les pages et routes d'un proche lisent sous le rôle `sylas_member`, qui
-- ne possède aucune table : il ne lit que les colonnes accordées ici, et la
-- base ne lui rend que les lignes que ses espaces lui ouvrent (Row-Level
-- Security). Même un bug dans une requête de SYLAS ne lui montrerait ni une
-- note d'Alex, ni son budget, ni un voyage qui ne lui est pas partagé.
--
-- Le rôle est créé (et accordé au rôle de SYLAS) par le migrateur avant cette
-- migration : un rôle vaut pour tout le serveur PostgreSQL, pas pour une base.
-- Les règles ne visent que `sylas_member` : le propriétaire des tables (SYLAS
-- lui-même, pour Alex et le travail de fond) n'est pas concerné.
-- Rappel : ne plus jamais modifier ce fichier une fois appliqué.

-- Le proche de la transaction, posé par withMemberScope (src/lib/db/member-scope.ts).
CREATE FUNCTION sylas_member_id() RETURNS text
  LANGUAGE sql STABLE
  AS $$ SELECT nullif(current_setting('sylas.member_id', true), '') $$;

CREATE FUNCTION sylas_member_can(space text) RETURNS boolean
  LANGUAGE sql STABLE
  AS $$ SELECT EXISTS (SELECT 1 FROM member_spaces WHERE user_id = sylas_member_id() AND member_spaces.space = sylas_member_can.space) $$;

GRANT USAGE ON SCHEMA public TO sylas_member;

-- ── Le proche lui-même ───────────────────────────────────────────────
ALTER TABLE member_spaces ENABLE ROW LEVEL SECURITY;
GRANT SELECT (user_id, space, level) ON member_spaces TO sylas_member;
CREATE POLICY member_reads_own_spaces ON member_spaces FOR SELECT TO sylas_member USING (user_id = sylas_member_id());

-- ── Livres ───────────────────────────────────────────────────────────
ALTER TABLE books ENABLE ROW LEVEL SECURITY;
-- Ni la note, ni les dates de lecture, ni l'étagère, ni l'ISBN, ni l'éditeur.
GRANT SELECT (item_id, authors, published_year, pages, genre, cover, cover_type, status) ON books TO sylas_member;
CREATE POLICY member_reads_books ON books FOR SELECT TO sylas_member
  USING (sylas_member_can('livres') AND status <> 'wishlist');

ALTER TABLE loans ENABLE ROW LEVEL SECURITY;
-- Jamais à qui un livre est prêté : seulement s'il l'est.
GRANT SELECT (item_id, direction, returned_on, created_at) ON loans TO sylas_member;
CREATE POLICY member_reads_loans ON loans FOR SELECT TO sylas_member
  USING (EXISTS (SELECT 1 FROM books b WHERE b.item_id = loans.item_id));

ALTER TABLE member_book_requests ENABLE ROW LEVEL SECURITY;
GRANT SELECT (id, user_id, book_item_id, task_item_id, created_at, cancelled_at) ON member_book_requests TO sylas_member;
CREATE POLICY member_reads_own_requests ON member_book_requests FOR SELECT TO sylas_member USING (user_id = sylas_member_id());

-- ── Calendrier ───────────────────────────────────────────────────────
ALTER TABLE calendars ENABLE ROW LEVEL SECURITY;
GRANT SELECT (id, display_name, shared_with_members, sync_enabled, removed_at) ON calendars TO sylas_member;
CREATE POLICY member_reads_calendars ON calendars FOR SELECT TO sylas_member
  USING (sylas_member_can('calendrier') AND shared_with_members AND removed_at IS NULL);

ALTER TABLE calendar_events ENABLE ROW LEVEL SECURITY;
-- Jamais l'objet iCalendar (notes, invités) : le lieu et l'état seulement.
GRANT SELECT (item_id, calendar_id, location, status, sync_state) ON calendar_events TO sylas_member;
CREATE POLICY member_reads_events ON calendar_events FOR SELECT TO sylas_member
  USING (EXISTS (SELECT 1 FROM calendars c WHERE c.id = calendar_events.calendar_id));

ALTER TABLE calendar_occurrences ENABLE ROW LEVEL SECURITY;
GRANT SELECT (event_item_id, starts_at, ends_at, all_day, title) ON calendar_occurrences TO sylas_member;
CREATE POLICY member_reads_occurrences ON calendar_occurrences FOR SELECT TO sylas_member
  USING (EXISTS (SELECT 1 FROM calendar_events e WHERE e.item_id = calendar_occurrences.event_item_id));

-- ── Maison ───────────────────────────────────────────────────────────
ALTER TABLE home_entities ENABLE ROW LEVEL SECURITY;
GRANT SELECT (entity_id, domain, name, area, state, attributes) ON home_entities TO sylas_member;
-- La même liste que memberVisible (src/domains/home/format.ts) : ni serrure,
-- ni alarme, ni porte, ni fenêtre, ni présence, ni scène, ni script.
CREATE POLICY member_reads_home ON home_entities FOR SELECT TO sylas_member
  USING (
    sylas_member_can('maison')
    AND (
      domain IN ('light', 'switch', 'fan', 'climate', 'media_player')
      OR (domain = 'cover' AND coalesce(attributes->>'deviceClass', '') NOT IN ('garage', 'gate', 'door'))
      OR (domain = 'sensor' AND attributes->>'deviceClass' IN ('temperature', 'humidity'))
    )
  );

-- ── Streameo ─────────────────────────────────────────────────────────
ALTER TABLE media_profiles ENABLE ROW LEVEL SECURITY;
GRANT SELECT (id, name, member_user_id) ON media_profiles TO sylas_member;
CREATE POLICY member_reads_own_profiles ON media_profiles FOR SELECT TO sylas_member
  USING (sylas_member_can('streameo') AND member_user_id = sylas_member_id());

ALTER TABLE media_watch ENABLE ROW LEVEL SECURITY;
GRANT SELECT (id, profile_id, media_id, kind, title, series_title, season, episode, year, duration_seconds, position_seconds, url, status,
  first_started_at, last_event_at, finished_at, finish_count) ON media_watch TO sylas_member;
CREATE POLICY member_reads_own_watch ON media_watch FOR SELECT TO sylas_member
  USING (EXISTS (SELECT 1 FROM media_profiles p WHERE p.id = media_watch.profile_id));

ALTER TABLE media_finishes ENABLE ROW LEVEL SECURITY;
GRANT SELECT (watch_id, finished_at) ON media_finishes TO sylas_member;
CREATE POLICY member_reads_own_finishes ON media_finishes FOR SELECT TO sylas_member
  USING (EXISTS (SELECT 1 FROM media_watch w WHERE w.id = media_finishes.watch_id));

ALTER TABLE media_settings ENABLE ROW LEVEL SECURITY;
GRANT SELECT (base_url) ON media_settings TO sylas_member;
CREATE POLICY member_reads_media_settings ON media_settings FOR SELECT TO sylas_member USING (sylas_member_can('streameo'));

-- ── Vacances ─────────────────────────────────────────────────────────
ALTER TABLE trip_members ENABLE ROW LEVEL SECURITY;
GRANT SELECT (trip_item_id, user_id) ON trip_members TO sylas_member;
CREATE POLICY member_reads_own_trips ON trip_members FOR SELECT TO sylas_member
  USING (sylas_member_can('vacances') AND user_id = sylas_member_id());

ALTER TABLE trips ENABLE ROW LEVEL SECURITY;
-- Ni le budget, ni le carnet, ni la couverture choisie.
GRANT SELECT (item_id, destination, starts_on, ends_on) ON trips TO sylas_member;
CREATE POLICY member_reads_trips ON trips FOR SELECT TO sylas_member
  USING (EXISTS (SELECT 1 FROM trip_members m WHERE m.trip_item_id = trips.item_id));

ALTER TABLE trip_stops ENABLE ROW LEVEL SECURITY;
GRANT SELECT (id, trip_id, place_id, position, arrive_on, leave_on, notes) ON trip_stops TO sylas_member;
CREATE POLICY member_reads_stops ON trip_stops FOR SELECT TO sylas_member
  USING (EXISTS (SELECT 1 FROM trips t WHERE t.item_id = trip_stops.trip_id));

ALTER TABLE places ENABLE ROW LEVEL SECURITY;
-- Ni les coordonnées, ni les jours où Alex y était.
GRANT SELECT (item_id, city, country_code) ON places TO sylas_member;
CREATE POLICY member_reads_places ON places FOR SELECT TO sylas_member
  USING (EXISTS (SELECT 1 FROM trip_stops s WHERE s.place_id = places.item_id));

ALTER TABLE trip_photos ENABLE ROW LEVEL SECURITY;
-- Ni le GPS ni la ville d'une photo.
GRANT SELECT (trip_id, asset_id, taken_at, local_day, video, favorite) ON trip_photos TO sylas_member;
CREATE POLICY member_reads_photos ON trip_photos FOR SELECT TO sylas_member
  USING (EXISTS (SELECT 1 FROM trips t WHERE t.item_id = trip_photos.trip_id));

ALTER TABLE item_links ENABLE ROW LEVEL SECURITY;
GRANT SELECT (from_item_id, to_item_id, relation) ON item_links TO sylas_member;
CREATE POLICY member_reads_checklist_links ON item_links FOR SELECT TO sylas_member
  USING (relation = 'prepares' AND EXISTS (SELECT 1 FROM trips t WHERE t.item_id = item_links.to_item_id));

-- ── Tâches et éléments : seulement ceux qu'un espace ouvert désigne ───
ALTER TABLE tasks ENABLE ROW LEVEL SECURITY;
-- Ni les notes, ni l'importance, ni le projet : le titre (dans items), l'état, l'échéance.
GRANT SELECT (item_id, status, due_on) ON tasks TO sylas_member;
CREATE POLICY member_reads_tasks ON tasks FOR SELECT TO sylas_member
  USING (
    EXISTS (SELECT 1 FROM member_book_requests r WHERE r.task_item_id = tasks.item_id)
    OR EXISTS (SELECT 1 FROM item_links l WHERE l.from_item_id = tasks.item_id)
  );

ALTER TABLE items ENABLE ROW LEVEL SECURITY;
-- Ni le résumé, ni les métadonnées, ni la source.
GRANT SELECT (id, kind, title, archived_at, created_at) ON items TO sylas_member;
CREATE POLICY member_reads_items ON items FOR SELECT TO sylas_member
  USING (
    EXISTS (SELECT 1 FROM books b WHERE b.item_id = items.id)
    OR EXISTS (SELECT 1 FROM calendar_events e WHERE e.item_id = items.id)
    OR EXISTS (SELECT 1 FROM trips t WHERE t.item_id = items.id)
    OR EXISTS (SELECT 1 FROM places p WHERE p.item_id = items.id)
    OR EXISTS (SELECT 1 FROM tasks t WHERE t.item_id = items.id)
  );
