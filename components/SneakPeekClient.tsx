"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { useCoalescedRealtimeRefresh, type RefreshContext } from "@/lib/hooks/use-coalesced-refresh";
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
    const latestLoadedAtRef = useRef(initial.failed ? 0 : initial.loadedAt);

    const refetch = useCallback(async ({ isCurrent }: RefreshContext) => {
        try {
            const fresh = await loadUpcomingEvents(from);
            if (!isCurrent() || fresh.loadedAt <= latestLoadedAtRef.current) return;
            latestLoadedAtRef.current = fresh.loadedAt;
            setData(fresh);
        } catch (err) {
            console.error("Failed to refresh upcoming events:", err);
        }
    }, [from]);

    useCoalescedRealtimeRefresh({
        refetch,
        channelName: "calendar_events_changes",
        buildChannel: (supabase, refresh, channelName) => supabase
            .channel(channelName)
            .on("postgres_changes", { event: "*", schema: "public", table: "calendar_events" }, refresh),
    });

    // Adopt only server snapshots that are newer than the latest applied
    // snapshot, so a stale render cannot overwrite a newer client refresh.
    // Do not invalidate a pending refresh: it may have started after this
    // snapshot and is ordered by its own loadedAt when it resolves. A failed
    // snapshot must not overwrite good data.
    useEffect(() => {
        if (initial.failed || initial.loadedAt <= latestLoadedAtRef.current) return;
        latestLoadedAtRef.current = initial.loadedAt;
        setData(initial);
    }, [initial]);

    return (
        <div className="p-2 h-full overflow-hidden flex flex-col">
            <h3 className="font-semibold mb-2">{t('upcomingEvents')}</h3>
            <div className="flex-1 overflow-auto">
                {data.events.length === 0 ? (
                    <p className="text-sm text-muted-foreground">{t('noEvents')}</p>
                ) : (
                    data.events.map((event) => {
                        const content = (
                            <div>
                                <div className="font-medium truncate">{event.articleTitle || t('untitled')}</div>
                                <div className="text-xs text-muted-foreground">
                                    {formatEventStart(event.eventStart, event.timezone, event.isAllDay, locale, data.defaultTimezone)}
                                </div>
                            </div>
                        );
                        const className = "text-sm border-l-4 pl-3 py-1 block hover:bg-accent/50 rounded-r-md transition-colors";
                        const style = { borderLeftColor: event.color };
                        return event.articleId ? (
                            <a key={event.id} href={`/news/${event.articleId}`} className={className} style={style}>
                                {content}
                            </a>
                        ) : (
                            <div key={event.id} className={className} style={style}>
                                {content}
                            </div>
                        );
                    })
                )}
            </div>
        </div>
    );
}
