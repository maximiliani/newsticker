BEGIN;

-- Enable real-time for the tables the homepage "Upcoming Events" panel
-- depends on, so it can update via targeted refetches instead of full-page
-- refreshes.
ALTER TABLE public.calendar_events REPLICA IDENTITY FULL;
ALTER TABLE public.calendar_subscriptions REPLICA IDENTITY FULL;
ALTER TABLE public.app_settings REPLICA IDENTITY FULL;

DO $$
DECLARE
    target_table text;
BEGIN
    FOREACH target_table IN ARRAY ARRAY['calendar_events', 'calendar_subscriptions', 'app_settings']
    LOOP
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = target_table
        ) THEN
            EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', target_table);
        END IF;
    END LOOP;
END $$;

COMMIT;
