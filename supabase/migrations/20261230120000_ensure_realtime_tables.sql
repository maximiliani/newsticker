BEGIN;

-- Ensure every table subscribed by the client is in the supabase_realtime
-- publication with FULL replica identity. Some environments enabled realtime
-- through the dashboard (publication only, no FULL identity), and
-- instagram_post_media was never added at all. All statements are idempotent
-- so this is safe regardless of which earlier migration has been applied.
ALTER TABLE public.articles REPLICA IDENTITY FULL;
ALTER TABLE public.instagram_posts REPLICA IDENTITY FULL;
ALTER TABLE public.instagram_accounts REPLICA IDENTITY FULL;
ALTER TABLE public.instagram_post_media REPLICA IDENTITY FULL;
ALTER TABLE public.calendar_events REPLICA IDENTITY FULL;
ALTER TABLE public.calendar_subscriptions REPLICA IDENTITY FULL;

DO $$
DECLARE
    table_name text;
BEGIN
    FOREACH table_name IN ARRAY ARRAY[
        'articles',
        'instagram_posts',
        'instagram_accounts',
        'instagram_post_media',
        'calendar_events',
        'calendar_subscriptions'
    ] LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = table_name
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', table_name);
        END IF;
    END LOOP;
END $$;

COMMIT;
