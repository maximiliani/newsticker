"use client";

import { useCallback, useEffect, useRef } from "react";
import type { RealtimeChannel, SupabaseClient } from "@supabase/supabase-js";
import { createClient } from "@/lib/supabase/client";

const COALESCE_MS = 2000;
const DEFAULT_MIN_INTERVAL_MS = 60_000;
const DEFAULT_FALLBACK_INTERVAL_MS = 30 * 60_000;

let channelSequence = 0;

export interface RefreshContext {
    /** True while this refresh is the latest one and the subscription is still mounted. */
    isCurrent: () => boolean;
}

interface Options {
    /** Performs the actual (targeted) refresh. Use `isCurrent` before committing the result. */
    refetch: (context: RefreshContext) => void | Promise<void>;
    /** Base topic name for the realtime channel. A unique suffix is added per subscription. */
    channelName: string;
    /** Builds the Supabase realtime channel wired to the coalesced refresh trigger. */
    buildChannel: (supabase: SupabaseClient, refresh: () => void, channelName: string) => RealtimeChannel;
    /** Minimum time between refreshes. */
    minIntervalMs?: number;
    /**
     * Safety-net interval for unattended displays in case the realtime socket
     * dies. Set to 0 to disable.
     */
    fallbackIntervalMs?: number;
    /**
     * Optional guard checked before a refresh runs. Returning false defers the
     * refresh (without consuming the minimum interval) until `replay()` is called.
     */
    canRefresh?: () => boolean;
}

/**
 * Wires a Supabase realtime subscription (plus an optional periodic safety
 * net) to a targeted refetch. Event bursts are coalesced and refreshes are
 * rate-limited, because each refresh hits the database. Refreshes scheduled
 * while the tab is hidden are replayed when the tab becomes visible again.
 *
 * Only the latest refresh may commit: each invocation receives an `isCurrent`
 * guard, and `invalidate()` cancels in-flight results when inputs change.
 */
export function useCoalescedRealtimeRefresh({
    refetch,
    channelName,
    buildChannel,
    minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
    fallbackIntervalMs = DEFAULT_FALLBACK_INTERVAL_MS,
    canRefresh,
}: Options) {
    const refetchRef = useRef(refetch);
    refetchRef.current = refetch;
    const buildChannelRef = useRef(buildChannel);
    buildChannelRef.current = buildChannel;
    const canRefreshRef = useRef(canRefresh);
    canRefreshRef.current = canRefresh;
    const lastRefreshAtRef = useRef(0);
    const pendingRef = useRef(false);
    const requestSeqRef = useRef(0);
    const activeRef = useRef(false);
    const replayRef = useRef<() => void>(() => {});

    const invalidate = useCallback(() => {
        requestSeqRef.current++;
    }, []);

    const replay = useCallback(() => {
        replayRef.current();
    }, []);

    useEffect(() => {
        activeRef.current = true;
        let timer: ReturnType<typeof setTimeout> | undefined;

        const runRefetch = () => {
            // A direct refresh (fallback tick, visibility replay) must cancel
            // any armed coalescing timeout, or that timeout would fire right
            // after and violate the minimum refresh interval.
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
            if (canRefreshRef.current && !canRefreshRef.current()) {
                // Defer without consuming the rate limit; the caller replays
                // once the blocking work settles.
                pendingRef.current = true;
                return;
            }
            lastRefreshAtRef.current = Date.now();
            pendingRef.current = false;
            const id = ++requestSeqRef.current;
            const isCurrent = () => activeRef.current && requestSeqRef.current === id;
            void Promise.resolve(refetchRef.current({ isCurrent })).catch((error) => {
                console.error("Failed to run refresh:", error);
            });
        };

        const refresh = () => {
            if (timer) clearTimeout(timer);
            const wait = Math.max(COALESCE_MS, minIntervalMs - (Date.now() - lastRefreshAtRef.current));
            timer = setTimeout(() => {
                timer = undefined;
                if (document.visibilityState !== "visible") {
                    pendingRef.current = true;
                    return;
                }
                runRefetch();
            }, wait);
        };

        const replayPending = () => {
            if (!pendingRef.current || document.visibilityState !== "visible") return;
            if (canRefreshRef.current && !canRefreshRef.current()) return;
            if (Date.now() - lastRefreshAtRef.current < minIntervalMs) {
                refresh();
                return;
            }
            runRefetch();
        };
        replayRef.current = replayPending;

        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") replayPending();
        };
        document.addEventListener("visibilitychange", onVisibilityChange);

        let fallbackTimer: ReturnType<typeof setInterval> | undefined;
        if (fallbackIntervalMs > 0) {
            fallbackTimer = setInterval(() => {
                if (document.visibilityState !== "visible") {
                    // Mark pending so returning to the tab replays the missed
                    // update (e.g. when the realtime socket is down).
                    pendingRef.current = true;
                    return;
                }
                if (Date.now() - lastRefreshAtRef.current < minIntervalMs) {
                    // Defer the blocked tick instead of dropping it, so a
                    // clock-driven change (e.g. an article becoming visible)
                    // is picked up once the minimum interval expires.
                    if (!timer) refresh();
                    return;
                }
                runRefetch();
            }, fallbackIntervalMs);
        }

        const supabase = createClient();
        // A unique topic per effect setup avoids reusing a channel that is
        // still leaving after an unmount/remount (or React StrictMode replay).
        const uniqueChannelName = `${channelName}-${++channelSequence}`;
        // The helper owns subscribing so callers cannot forget it.
        const channel = buildChannelRef.current(supabase, refresh, uniqueChannelName).subscribe();

        return () => {
            activeRef.current = false;
            requestSeqRef.current++;
            if (timer) clearTimeout(timer);
            if (fallbackTimer) clearInterval(fallbackTimer);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            void supabase.removeChannel(channel);
        };
        // The refetch, channel builder, and guard are read through refs, so
        // re-subscribing is not tied to their inline identities.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [channelName, minIntervalMs, fallbackIntervalMs]);

    return { invalidate, replay };
}
