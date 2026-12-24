import {SneakPeekClient} from "@/components/SneakPeekClient";
import {loadUpcomingEvents} from "@/features/calendar/services/feed-actions";

export async function SneakPeek({ searchParams }: { searchParams: Promise<{ from?: string, to?: string }> }) {
    const { from } = await searchParams;
    const initial = await loadUpcomingEvents(from);
    return <SneakPeekClient initial={initial} from={from} />;
}
