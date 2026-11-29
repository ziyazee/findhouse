-- Photos are sorted into rooms as they arrive on WhatsApp, and a sweep every 5 minutes sorts any photo still without a
-- room. Run after 026, and before deploying the whatsapp-webhook, process-submission and classify-images bundles.
--   • whatsapp_submission_messages.media_category / media_ai_description / media_ai_confidence — the room the webhook
--     found for a photo, kept on its message until the listing is built.
--   • property_media.classify_attempts — failed tries for a photo; the sweep gives up after 5.
--   • copy_message_rooms(listing) — gives a listing's photos the rooms found for their messages.
--   • claim_photo_sorting(listing, seconds) — one classify-images run per listing at a time.
--   • cron job "classify-images-sweep" — needs two Vault secrets (Project Settings → Vault, or in SQL):
--       select vault.create_secret('https://<project-ref>.supabase.co', 'project_url');
--       select vault.create_secret('<service_role key, the legacy JWT one>', 'service_role_key');

ALTER TABLE public.whatsapp_submission_messages ADD COLUMN IF NOT EXISTS media_category text;
ALTER TABLE public.whatsapp_submission_messages ADD COLUMN IF NOT EXISTS media_ai_description text;
ALTER TABLE public.whatsapp_submission_messages ADD COLUMN IF NOT EXISTS media_ai_confidence numeric(4,3);
ALTER TABLE public.property_media ADD COLUMN IF NOT EXISTS classify_attempts smallint NOT NULL DEFAULT 0;

CREATE INDEX IF NOT EXISTS idx_submission_messages_storage_path
  ON public.whatsapp_submission_messages(media_storage_path) WHERE media_storage_path IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_property_media_storage_path
  ON public.property_media(storage_path);

-- Fills only photos with no room yet, so a room the broker picked is never replaced. Returns how many of the
-- listing's photos still have no room.
CREATE OR REPLACE FUNCTION public.copy_message_rooms(p_property_id uuid)
RETURNS integer
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  remaining integer;
BEGIN
  UPDATE property_media pm
  SET category = m.media_category,
      ai_description = m.media_ai_description,
      ai_confidence = m.media_ai_confidence
  FROM whatsapp_submission_messages m
  WHERE pm.property_id = p_property_id
    AND pm.media_type = 'image'
    AND pm.category IS NULL
    AND m.media_storage_path = pm.storage_path
    AND m.media_category IS NOT NULL;

  SELECT count(*) INTO remaining
  FROM property_media
  WHERE property_id = p_property_id AND media_type = 'image' AND category IS NULL;
  RETURN remaining;
END
$$;
REVOKE ALL ON FUNCTION public.copy_message_rooms(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.copy_message_rooms(uuid) TO service_role;

-- classify-images marks a listing PROCESSING while it sorts its photos, so two runs don't send the same photos. A run
-- that crashed leaves the mark behind; after p_stale_seconds it no longer counts. True when this run may go ahead.
CREATE OR REPLACE FUNCTION public.claim_photo_sorting(p_property_id uuid, p_stale_seconds integer)
RETURNS boolean
LANGUAGE sql
SET search_path = public
AS $$
  WITH claimed AS (
    UPDATE properties
    SET image_classification_status = 'PROCESSING',
        image_classification_metadata = jsonb_build_object('started_at', now())
    WHERE id = p_property_id
      AND (
        image_classification_status <> 'PROCESSING'
        OR (image_classification_metadata ->> 'started_at') IS NULL
        OR (image_classification_metadata ->> 'started_at')::timestamptz < now() - make_interval(secs => p_stale_seconds)
      )
    RETURNING id
  )
  SELECT EXISTS (SELECT 1 FROM claimed)
$$;
REVOKE ALL ON FUNCTION public.claim_photo_sorting(uuid, integer) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_photo_sorting(uuid, integer) TO service_role;

-- ── Sweep: every 5 minutes, classify-images sorts photos that still have no room ─────────────────────────────────
CREATE EXTENSION IF NOT EXISTS pg_cron WITH SCHEMA pg_catalog;
CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

SELECT cron.schedule(
  'classify-images-sweep',
  '*/5 * * * *',
  $$
  SELECT net.http_post(
    url := (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'project_url') || '/functions/v1/classify-images',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'Authorization', 'Bearer ' || (SELECT decrypted_secret FROM vault.decrypted_secrets WHERE name = 'service_role_key')
    ),
    body := '{"sweep": true}'::jsonb,
    timeout_milliseconds := 10000
  );
  $$
);
