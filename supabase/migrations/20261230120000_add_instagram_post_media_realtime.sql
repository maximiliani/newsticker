BEGIN;

-- Enable real-time for instagram_post_media. The Instagram feed subscribes to
-- this table so media downloads completing (local URL swaps) refresh the
-- client, but the table was never added to the supabase_realtime publication.
-- Kept in its own migration because database changes only land on main; this
-- is idempotent and safe even if the earlier calendar_events migration has
-- already been applied.
ALTER TABLE public.instagram_post_media REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'instagram_post_media'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.instagram_post_media;
    END IF;
END $$;

COMMIT;
