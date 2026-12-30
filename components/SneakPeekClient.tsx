"use client";

import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useCoalescedRealtimeRefresh } from "@/lib/hooks/use-coalesced-refresh";
import { loadUpcomingEvents, type UpcomingEventsPage } from "@/features/calendar/services/feed-actions";
import { isValidTimezone } from "@/i18n/config";

function formatEventStart(start: string, timezone: string | null, isAllDay: boolean, locale: string, fallbackZone: string): string {
    const date = new Date(start);
    if (isAllDay) {
        return new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeZone: 'UTC'}).format(date);
    }
    const timeZone = isValidTimezone(timezone) ? timezone : fallbackZone;
    return new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short', timeZone}).format(date);
}

/**
 * Client side of the homepage "Upcoming Events" panel: renders the
 * server-loaded events and keeps them fresh via a calendar_events realtime
 * subscription, with a 30-minute safety net for unattended displays.
 */
export function SneakPeekClient({ initial, from }: { initial: UpcomingEventsPage; from?: string }) {
    const t = useTranslations("Calendar");
    const locale = useLocale();
    const [data, setData] = useState(initial);

    // Adopt newer server snapshots (e.g. after a failed initial query
    // recovers, or a language switch re-renders the panel) — the server
    // render is always at least as fresh as local state. A failed snapshot
    // must not overwrite good data, though.
    useEffect(() => {
        if (initial.failed) return;
        setData(initial);
    }, [initial]);

    const refetch = useCallback(() => {
        loadUpcomingEvents(from)
            .then((fresh) => setData(fresh))
            .catch((err) => console.error("Failed to refresh upcoming events:", err));
    }, [from]);

    useCoalescedRealtimeRefresh({
        refetch,
        buildChannel: (supabase, refresh) => supabase
            .channel("calendar_events_changes")
            .on("postgres_changes", { event: "*", schema: "public", table: "calendar_events" }, refresh),
    });

    return (
        <div className="p-2 h-full overflow-hidden flex flex-col">
            <h3 className="font-semibold mb-2">{t('upcomingEvents')}</h3>
            <div className="flex-1 overflow-auto">
                {data.events.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('noEvents')}</p>
                ) : (
                    data.events.map((event) => (
                        <a
                            href={`/news/${event.articleId}`}
                            key={event.id}
                            className="text-sm border-l-4 pl-3 py-1 block hover:bg-accent/50 rounded-r-md transition-colors"
                            style={{ borderLeftColor: event.color }}
                        >
                            <div>
                                <div className="font-medium truncate">{event.articleTitle || t('untitled')}</div>
                                <div className="text-xs text-muted-foreground">
                                    {formatEventStart(event.eventStart, event.timezone, event.isAllDay, locale, data.defaultTimezone)}
                                </div>
                            </div>
                        </a>
                    ))
                )}
            </div>
        </div>
    );
}
