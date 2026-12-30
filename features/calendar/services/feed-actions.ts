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
    /** Set on fallback payloads after a failed load, so clients can distinguish them from a valid empty result. */
    failed?: boolean;
}

type RelatedRow<T> = T | T[] | null;

interface CalendarEventRow {
    id: string | number;
    event_start: string;
    timezone: string | null;
    is_all_day: boolean | null;
    articles: RelatedRow<{ id: string; title: string | null }>;
    calendar_subscriptions: RelatedRow<{ color: string | null }>;
}

function firstRelated<T>(value: RelatedRow<T>): T | null {
    return Array.isArray(value) ? (value[0] ?? null) : value;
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

    const rows = (events ?? []) as CalendarEventRow[];
    return {
        defaultTimezone,
        events: rows.map((event) => {
            const article = firstRelated(event.articles);
            const subscription = firstRelated(event.calendar_subscriptions);
            return {
                id: String(event.id),
                eventStart: event.event_start,
                timezone: event.timezone ?? null,
                isAllDay: !!event.is_all_day,
                articleId: article?.id ?? null,
                articleTitle: article?.title ?? null,
                color: subscription?.color || '#3B82F6',
            };
        }),
    };
}
