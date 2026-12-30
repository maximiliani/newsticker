import {SneakPeekClient} from "@/components/SneakPeekClient";
import {loadUpcomingEvents, type UpcomingEventsPage} from "@/features/calendar/services/feed-actions";
import {DEFAULT_TIMEZONE} from "@/i18n/config";

export async function SneakPeek({ searchParams }: { searchParams: Promise<{ from?: string, to?: string }> }) {
    const { from } = await searchParams;
    // Degrade gracefully: a failing calendar query must not take down the
    // whole homepage via the error boundary.
    let initial: UpcomingEventsPage;
    try {
        initial = await loadUpcomingEvents(from);
    } catch (error) {
        console.error("Failed to load upcoming events:", error);
        initial = { events: [], defaultTimezone: DEFAULT_TIMEZONE, loadedAt: 0, failed: true };
    }
    // Keying by the range remounts the client when the calendar filter
    // changes, so it consumes the freshly rendered events instead of
    // keeping the previous range's state.
    return <SneakPeekClient key={from ?? "default"} initial={initial} from={from} />;
}
