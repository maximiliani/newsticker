BEGIN;

-- Enable real-time for calendar_events so the homepage "Upcoming Events"
-- panel can update via targeted refetches instead of full-page refreshes.
ALTER TABLE public.calendar_events REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM pg_publication_tables
        WHERE pubname = 'supabase_realtime'
          AND schemaname = 'public'
          AND tablename = 'calendar_events'
    ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.calendar_events;
    END IF;
END $$;

COMMIT;
