"use client";

import { useCallback } from "react";
import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useCoalescedRealtimeRefresh, type RefreshContext } from "@/lib/hooks/use-coalesced-refresh";
import { useLiveServerSnapshot } from "@/lib/hooks/use-live-server-snapshot";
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
    const { snapshot: data, commit, update } = useLiveServerSnapshot(initial);

    const refetch = useCallback(async ({ isCurrent }: RefreshContext) => {
        try {
            const fresh = await loadUpcomingEvents(from);
            commit(fresh, { isCurrent });
        } catch (err) {
            console.error("Failed to refresh upcoming events:", err);
        }
    }, [from, commit]);

    const handleDelete = useCallback((table: string, oldRecord: Record<string, unknown>) => {
        if (table !== "calendar_events" || typeof oldRecord.id !== "string") return;
        const deletedId = oldRecord.id;
        update((current) => ({
            ...current,
            events: current.events.filter((event) => event.id !== deletedId),
        }));
    }, [update]);

    useCoalescedRealtimeRefresh({
        refetch,
        // Also watch subscription metadata so colour/name edits refresh the
        // panel without waiting for the fallback interval.
        channelName: "calendar_events_changes",
        // Only the public metadata columns are needed as a refresh trigger;
        // keep private fields (ical_url, CalDAV URLs, vault_secret_id) out of
        // the browser payload entirely.
        tables: [
            "calendar_events",
            { table: "calendar_subscriptions", select: ["id", "name", "color"] },
        ],
        onDelete: handleDelete,
    });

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
                            <Link key={event.id} href={`/news/${event.articleId}`} prefetch={false} className={className} style={style}>
                                {content}
                            </Link>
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
