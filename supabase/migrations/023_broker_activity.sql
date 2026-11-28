-- What each broker does with their listings, for the admin page. Run after 022.
--   • created — every listing, with where it came from: WhatsApp (it has a submission) or the dashboard.
--   • edited  — a broker changing a WhatsApp listing in the dashboard, with what they changed: detail columns
--               (price, location …), or photos, videos, room (a photo moved to another room) and cover.
--               Only broker changes count: the WhatsApp build and photo sorting run with the service key.
--               Status (rented, sold) and public/private aren't corrections, so they aren't edits.
--   • deleted — every deletion, keeping the title and how many photos and videos it had.
-- Rows outlive the listing (no foreign key to properties), so deletions stay countable.
-- The table is closed to every key; the admin page reads it through the two service-only functions at the end.

CREATE TABLE IF NOT EXISTS public.property_activity (
  id                 bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  broker_id          uuid REFERENCES public.brokers(id) ON DELETE CASCADE,
  property_id        uuid NOT NULL,
  source             text NOT NULL CHECK (source IN ('whatsapp', 'dashboard')),
  kind               text NOT NULL CHECK (kind IN ('created', 'edited', 'deleted')),
  fields             text[] NOT NULL DEFAULT '{}',
  listing_created_at timestamptz NOT NULL,
  title              text,
  photos             integer,
  videos             integer,
  created_at         timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS property_activity_broker_time ON public.property_activity (broker_id, created_at DESC);
CREATE INDEX IF NOT EXISTS property_activity_property ON public.property_activity (property_id, kind);

ALTER TABLE public.property_activity ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.listing_source(p_session_id uuid)
RETURNS text
LANGUAGE sql
IMMUTABLE
AS $$ SELECT CASE WHEN p_session_id IS NULL THEN 'dashboard' ELSE 'whatsapp' END $$;

-- ── Listings: created, edited, deleted ───────────────────────────────────────

CREATE OR REPLACE FUNCTION public.log_property_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  changed text[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.property_activity (broker_id, property_id, source, kind, listing_created_at, title)
    VALUES (NEW.broker_id, NEW.id, public.listing_source(NEW.session_id), 'created', NEW.created_at, NEW.title);
    RETURN NEW;
  END IF;

  IF TG_OP = 'DELETE' THEN
    -- Before the delete, while its photos and videos can still be counted.
    INSERT INTO public.property_activity (broker_id, property_id, source, kind, listing_created_at, title, photos, videos)
    VALUES (
      OLD.broker_id, OLD.id, public.listing_source(OLD.session_id), 'deleted', OLD.created_at, OLD.title,
      (SELECT count(*) FROM public.property_media m WHERE m.property_id = OLD.id AND m.media_type = 'image'),
      (SELECT count(*) FROM public.property_media m WHERE m.property_id = OLD.id AND m.media_type = 'video')
    );
    RETURN OLD;
  END IF;

  IF NEW.session_id IS NULL OR public.current_broker_id() IS NULL THEN RETURN NEW; END IF;

  -- The form saves every field, so compare values. An empty text and no value count as the same.
  SELECT coalesce(array_agg(n.key ORDER BY n.key), '{}') INTO changed
  FROM jsonb_each(to_jsonb(NEW)) n
  WHERE n.key NOT IN (
      'id', 'broker_id', 'session_id', 'slug', 'short_id', 'created_at', 'updated_at', 'status', 'is_public',
      'raw_data', 'cover_image_id', 'preview_image_path', 'image_classification_status', 'image_classification_metadata'
    )
    AND nullif(nullif(n.value, 'null'::jsonb), '""'::jsonb)
        IS DISTINCT FROM nullif(nullif(to_jsonb(OLD) -> n.key, 'null'::jsonb), '""'::jsonb);

  IF cardinality(changed) > 0 THEN
    INSERT INTO public.property_activity (broker_id, property_id, source, kind, fields, listing_created_at)
    VALUES (NEW.broker_id, NEW.id, 'whatsapp', 'edited', changed, NEW.created_at);
  END IF;
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS properties_log_insert_update ON public.properties;
CREATE TRIGGER properties_log_insert_update
  AFTER INSERT OR UPDATE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.log_property_activity();

DROP TRIGGER IF EXISTS properties_log_delete ON public.properties;
CREATE TRIGGER properties_log_delete
  BEFORE DELETE ON public.properties
  FOR EACH ROW EXECUTE FUNCTION public.log_property_activity();

-- ── Photos and videos of a WhatsApp listing, changed by its broker ───────────
-- Adding five photos, or switching the cover (two rows change), is one edit: a change of the same kind within
-- 10 minutes of the last one joins it.

CREATE OR REPLACE FUNCTION public.log_media_activity()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  media public.property_media;
  listing public.properties;
  field text;
BEGIN
  IF public.current_broker_id() IS NULL THEN RETURN NULL; END IF;
  media := CASE WHEN TG_OP = 'DELETE' THEN OLD ELSE NEW END;

  IF TG_OP = 'UPDATE' THEN
    field := CASE
      WHEN NEW.category IS DISTINCT FROM OLD.category THEN 'room'
      WHEN NEW.is_cover IS DISTINCT FROM OLD.is_cover THEN 'cover'
    END;
  ELSE
    field := CASE WHEN media.media_type = 'video' THEN 'videos' ELSE 'photos' END;
  END IF;
  IF field IS NULL THEN RETURN NULL; END IF;

  -- Not found while the listing itself is being deleted: its photos go with it.
  SELECT * INTO listing FROM public.properties WHERE id = media.property_id;
  IF NOT FOUND OR listing.session_id IS NULL THEN RETURN NULL; END IF;

  IF EXISTS (
    SELECT 1 FROM public.property_activity a
    WHERE a.property_id = listing.id AND a.kind = 'edited' AND field = ANY (a.fields)
      AND a.created_at > now() - interval '10 minutes'
  ) THEN RETURN NULL; END IF;

  INSERT INTO public.property_activity (broker_id, property_id, source, kind, fields, listing_created_at)
  VALUES (listing.broker_id, listing.id, 'whatsapp', 'edited', ARRAY[field], listing.created_at);
  RETURN NULL;
END
$$;

DROP TRIGGER IF EXISTS property_media_log ON public.property_media;
CREATE TRIGGER property_media_log
  AFTER INSERT OR UPDATE OR DELETE ON public.property_media
  FOR EACH ROW EXECUTE FUNCTION public.log_media_activity();

-- ── For the admin page (service key only) ────────────────────────────────────

-- One row per broker. "Quick deletes" are listings deleted within 24 hours of being created: usually wrong details.
CREATE OR REPLACE FUNCTION public.admin_broker_stats()
RETURNS TABLE (
  broker_id           uuid,
  listings_created    integer,
  from_whatsapp       integer,
  from_dashboard      integer,
  listings_7d         integer,
  listings_30d        integer,
  live_listings       integer,
  whatsapp_edited     integer,
  edits               integer,
  deleted             integer,
  quick_deletes       integer,
  last_submission_at  timestamptz,
  top_fields          jsonb
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    b.id,
    (SELECT count(*) FROM property_activity a WHERE a.broker_id = b.id AND a.kind = 'created')::int,
    (SELECT count(*) FROM property_activity a WHERE a.broker_id = b.id AND a.kind = 'created' AND a.source = 'whatsapp')::int,
    (SELECT count(*) FROM property_activity a WHERE a.broker_id = b.id AND a.kind = 'created' AND a.source = 'dashboard')::int,
    (SELECT count(*) FROM property_activity a WHERE a.broker_id = b.id AND a.kind = 'created' AND a.created_at > now() - interval '7 days')::int,
    (SELECT count(*) FROM property_activity a WHERE a.broker_id = b.id AND a.kind = 'created' AND a.created_at > now() - interval '30 days')::int,
    (SELECT count(*) FROM properties p WHERE p.broker_id = b.id)::int,
    (SELECT count(DISTINCT a.property_id) FROM property_activity a WHERE a.broker_id = b.id AND a.kind = 'edited')::int,
    (SELECT count(*) FROM property_activity a WHERE a.broker_id = b.id AND a.kind = 'edited')::int,
    (SELECT count(*) FROM property_activity a WHERE a.broker_id = b.id AND a.kind = 'deleted')::int,
    (SELECT count(*) FROM property_activity a WHERE a.broker_id = b.id AND a.kind = 'deleted'
       AND a.created_at - a.listing_created_at < interval '24 hours')::int,
    (SELECT max(s.created_at) FROM whatsapp_submissions s WHERE s.broker_id = b.id),
    coalesce((
      SELECT jsonb_agg(jsonb_build_object('field', f.field, 'count', f.n) ORDER BY f.n DESC, f.field)
      FROM (
        SELECT x.field, count(*) AS n
        FROM property_activity a, unnest(a.fields) AS x(field)
        WHERE a.broker_id = b.id AND a.kind = 'edited'
        GROUP BY x.field
        ORDER BY n DESC, x.field
        LIMIT 5
      ) f
    ), '[]'::jsonb)
  FROM brokers b
$$;
REVOKE ALL ON FUNCTION public.admin_broker_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_broker_stats() TO service_role;

-- A broker's listings, newest first: the ones they have now and the ones they deleted.
CREATE OR REPLACE FUNCTION public.admin_broker_listings(p_broker_id uuid)
RETURNS TABLE (
  id                uuid,
  title             text,
  source            text,
  status            text,
  created_at        timestamptz,
  deleted_at        timestamptz,
  photos            integer,
  videos            integer,
  edits             integer,
  edited_fields     text[]
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT l.id, l.title, l.source, l.status, l.created_at, l.deleted_at, l.photos, l.videos,
    (SELECT count(*) FROM property_activity a WHERE a.property_id = l.id AND a.kind = 'edited')::int,
    coalesce((
      SELECT array_agg(DISTINCT x.field ORDER BY x.field)
      FROM property_activity a, unnest(a.fields) AS x(field)
      WHERE a.property_id = l.id AND a.kind = 'edited'
    ), '{}')
  FROM (
    SELECT p.id, p.title, listing_source(p.session_id) AS source, p.status::text AS status, p.created_at,
      NULL::timestamptz AS deleted_at,
      (SELECT count(*) FROM property_media m WHERE m.property_id = p.id AND m.media_type = 'image')::int AS photos,
      (SELECT count(*) FROM property_media m WHERE m.property_id = p.id AND m.media_type = 'video')::int AS videos
    FROM properties p
    WHERE p.broker_id = p_broker_id
    UNION ALL
    SELECT a.property_id, a.title, a.source, 'deleted', a.listing_created_at, a.created_at, a.photos, a.videos
    FROM property_activity a
    WHERE a.broker_id = p_broker_id AND a.kind = 'deleted'
  ) l
  ORDER BY l.created_at DESC
$$;
REVOKE ALL ON FUNCTION public.admin_broker_listings(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_broker_listings(uuid) TO service_role;
