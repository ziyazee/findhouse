-- How big each photo and video is, so the admin page can show photo size and video size per listing and per broker.
-- Run after 023.
--   • whatsapp_submission_messages.media_size_bytes — set by the webhook once the file is stored.
--   • property_media.size_bytes — copied from the message when a WhatsApp listing is built, or the file size of a
--     dashboard upload. Files stored before this migration have none and count as 0.
--   • property_activity.photo_bytes / video_bytes — kept when a listing is deleted, like its photo and video counts.

ALTER TABLE public.whatsapp_submission_messages ADD COLUMN IF NOT EXISTS media_size_bytes bigint;
ALTER TABLE public.property_media ADD COLUMN IF NOT EXISTS size_bytes bigint;
ALTER TABLE public.property_activity ADD COLUMN IF NOT EXISTS photo_bytes bigint;
ALTER TABLE public.property_activity ADD COLUMN IF NOT EXISTS video_bytes bigint;

-- As in 023, with the deleted listing's photo and video sizes kept too.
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
    INSERT INTO public.property_activity
      (broker_id, property_id, source, kind, listing_created_at, title, photos, videos, photo_bytes, video_bytes)
    SELECT OLD.broker_id, OLD.id, public.listing_source(OLD.session_id), 'deleted', OLD.created_at, OLD.title,
      count(*) FILTER (WHERE m.media_type = 'image'),
      count(*) FILTER (WHERE m.media_type = 'video'),
      coalesce(sum(m.size_bytes) FILTER (WHERE m.media_type = 'image'), 0),
      coalesce(sum(m.size_bytes) FILTER (WHERE m.media_type = 'video'), 0)
    FROM public.property_media m
    WHERE m.property_id = OLD.id;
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

-- admin_broker_stats() gains photo_bytes and video_bytes: the photos and videos on the broker's listings now.
-- Its result columns change, so it is dropped and created again.
DROP FUNCTION IF EXISTS public.admin_broker_stats();
CREATE FUNCTION public.admin_broker_stats()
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
  top_fields          jsonb,
  photo_bytes         bigint,
  video_bytes         bigint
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
    ), '[]'::jsonb),
    (SELECT coalesce(sum(m.size_bytes), 0) FROM property_media m JOIN properties p ON p.id = m.property_id
       WHERE p.broker_id = b.id AND m.media_type = 'image')::bigint,
    (SELECT coalesce(sum(m.size_bytes), 0) FROM property_media m JOIN properties p ON p.id = m.property_id
       WHERE p.broker_id = b.id AND m.media_type = 'video')::bigint
  FROM brokers b
$$;
REVOKE ALL ON FUNCTION public.admin_broker_stats() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_broker_stats() TO service_role;

-- admin_broker_listings() gains photo_bytes and video_bytes for each listing; dropped and created again for the same reason.
DROP FUNCTION IF EXISTS public.admin_broker_listings(uuid);
CREATE FUNCTION public.admin_broker_listings(p_broker_id uuid)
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
  edited_fields     text[],
  photo_bytes       bigint,
  video_bytes       bigint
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
    ), '{}'),
    l.photo_bytes, l.video_bytes
  FROM (
    SELECT p.id, p.title, listing_source(p.session_id) AS source, p.status::text AS status, p.created_at,
      NULL::timestamptz AS deleted_at, m.photos, m.videos, m.photo_bytes, m.video_bytes
    FROM properties p
    CROSS JOIN LATERAL (
      SELECT
        (count(*) FILTER (WHERE pm.media_type = 'image'))::int AS photos,
        (count(*) FILTER (WHERE pm.media_type = 'video'))::int AS videos,
        coalesce(sum(pm.size_bytes) FILTER (WHERE pm.media_type = 'image'), 0)::bigint AS photo_bytes,
        coalesce(sum(pm.size_bytes) FILTER (WHERE pm.media_type = 'video'), 0)::bigint AS video_bytes
      FROM property_media pm
      WHERE pm.property_id = p.id
    ) m
    WHERE p.broker_id = p_broker_id
    UNION ALL
    SELECT a.property_id, a.title, a.source, 'deleted', a.listing_created_at, a.created_at, a.photos, a.videos,
      coalesce(a.photo_bytes, 0), coalesce(a.video_bytes, 0)
    FROM property_activity a
    WHERE a.broker_id = p_broker_id AND a.kind = 'deleted'
  ) l
  ORDER BY l.created_at DESC
$$;
REVOKE ALL ON FUNCTION public.admin_broker_listings(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.admin_broker_listings(uuid) TO service_role;
