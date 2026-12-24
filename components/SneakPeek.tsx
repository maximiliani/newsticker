import {SneakPeekClient} from "@/components/SneakPeekClient";
import {loadUpcomingEvents} from "@/features/calendar/services/feed-actions";

export async function SneakPeek({ searchParams }: { searchParams: Promise<{ from?: string, to?: string }> }) {
    const { from } = await searchParams;
    const initial = await loadUpcomingEvents(from);
    // Keying by the range remounts the client when the calendar filter
    // changes, so it consumes the freshly rendered events instead of
    // keeping the previous range's state.
    return <SneakPeekClient key={from ?? "default"} initial={initial} from={from} />;
}
