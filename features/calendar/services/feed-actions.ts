"use server";

import { createClient } from "@/lib/supabase/server";
import { DEFAULT_TIMEZONE, isValidTimezone } from "@/i18n/config";

export interface UpcomingEvent {
    id: string;
    eventStart: string;
    timezone: string | null;
    isAllDay: boolean;
    articleId: string | null;
    articleTitle: string | null;
    color: string;
}

export interface UpcomingEventsPage {
    events: UpcomingEvent[];
    defaultTimezone: string;
    /** Server timestamp of when this snapshot read started; used to reject stale snapshots. */
    loadedAt: number;
    /** Set on fallback payloads after a failed load, so clients can distinguish them from a valid empty result. */
    failed?: boolean;
}

interface CalendarEventRow {
    id: string | number;
    event_start: string;
    timezone: string | null;
    is_all_day: boolean | null;
    articles: { id: string; title: string | null } | null;
    calendar_subscriptions: { color: string | null } | null;
}

/**
 * Loads the next 14 days of calendar events for the homepage
 * "Upcoming Events" panel.
 */
export async function loadUpcomingEvents(from?: string): Promise<UpcomingEventsPage> {
    const supabase = await createClient();
    const { data: tzSetting } = await supabase
        .from('app_settings')
        .select('value')
        .eq('key', 'default_timezone')
        .maybeSingle();
    const defaultTimezone = isValidTimezone(tzSetting?.value) ? tzSetting.value : DEFAULT_TIMEZONE;

    // Default to today if no 'from' date is provided
    let startDate = new Date();
    if (from) {
        const parsedFrom = new Date(from);
        if (!isNaN(parsedFrom.getTime())) {
            startDate = parsedFrom;
        }
    }

    // Show events for the next 14 days
    const endDate = new Date(startDate);
    endDate.setDate(startDate.getDate() + 14);

    // Stamp when the actual events read starts so a slow preliminary query
    // cannot give newer event data an older ordering timestamp.
    const loadedAt = Date.now();
    const { data: events, error } = await supabase
        .from('calendar_events')
        .select(`
            id,
            event_start,
            timezone,
            is_all_day,
            articles(id, title),
            calendar_subscriptions(color)
        `)
        .gte('event_start', startDate.toISOString())
        .lte('event_start', endDate.toISOString())
        .order('event_start', { ascending: true })
        .limit(20);

    if (error) {
        console.error('Failed to load upcoming events:', error);
        throw new Error('Failed to load upcoming events');
    }

    const rows = (events ?? []) as unknown as CalendarEventRow[];
    return {
        defaultTimezone,
        loadedAt,
        events: rows.map((event) => ({
            id: String(event.id),
            eventStart: event.event_start,
            timezone: event.timezone ?? null,
            isAllDay: !!event.is_all_day,
            articleId: event.articles?.id ?? null,
            articleTitle: event.articles?.title ?? null,
            color: event.calendar_subscriptions?.color || '#3B82F6',
        })),
    };
}
