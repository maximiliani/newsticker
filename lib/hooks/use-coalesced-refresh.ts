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

export type RealtimeTable =
    | string
    | {
        table: string;
        event?: "*" | "INSERT" | "UPDATE" | "DELETE";
        /**
         * Columns included in the change payload. Defaults to the full row
         * (minus columns the subscribing role cannot select). Use this to
         * keep sensitive columns out of public subscriptions entirely.
         */
        select?: string[];
    };

interface Options {
    /** Performs the actual (targeted) refresh. Use `isCurrent` before committing the result. */
    refetch: (context: RefreshContext) => void | Promise<void>;
    /** Base topic name for the realtime channel. A unique suffix is added per subscription. */
    channelName: string;
    /** Public tables to subscribe to via Supabase realtime postgres_changes. */
    tables: RealtimeTable[];
    /**
     * Called synchronously for DELETE events, before the coalesced refetch,
     * so callers can remove the row from local state immediately. Under RLS
     * `oldRecord` only contains the primary key columns.
     */
    onDelete?: (table: string, oldRecord: Record<string, unknown>) => void;
    /** Minimum time between refreshes. */
    minIntervalMs?: number;
    /**
     * Safety-net interval for unattended displays in case the realtime socket
     * dies. Set to 0 to disable.
     */
    fallbackIntervalMs?: number;
    /**
     * While true, refreshes are deferred (without consuming the minimum
     * interval) and replayed automatically once this becomes false.
     */
    busy?: boolean;
}

function subscribeToTables(
    supabase: SupabaseClient,
    channelName: string,
    tables: RealtimeTable[],
    refresh: () => void,
    onDelete: (table: string, oldRecord: Record<string, unknown>) => void,
): RealtimeChannel[] {
    // One channel per table so a binding for an unpublished/invalid table
    // cannot reject delivery for the other tables.
    return tables.map((entry) => {
        const { table, event = "*", select } = typeof entry === "string" ? { table: entry } : entry;
        const topic = `${channelName}-${table}-${++channelSequence}`;
        const binding = { event, schema: "public", table, ...(select ? { select } : {}) };
        return supabase
            .channel(topic)
            .on("postgres_changes", binding, (payload) => {
                if (payload.eventType === "DELETE") {
                    onDelete(table, payload.old as Record<string, unknown>);
                }
                refresh();
            })
            .subscribe((status, error) => {
                if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") {
                    console.error(`Realtime channel ${topic} failed: ${status}`, error);
                }
            });
    });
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
    tables,
    onDelete,
    minIntervalMs = DEFAULT_MIN_INTERVAL_MS,
    fallbackIntervalMs = DEFAULT_FALLBACK_INTERVAL_MS,
    busy = false,
}: Options) {
    const refetchRef = useRef(refetch);
    const tablesRef = useRef(tables);
    const onDeleteRef = useRef(onDelete);
    const busyRef = useRef(busy);
    const lastRefreshAtRef = useRef(0);
    const pendingRef = useRef(false);
    const requestSeqRef = useRef(0);
    const activeRef = useRef(false);
    const replayPendingRef = useRef<() => void>(() => {});

    useEffect(() => {
        refetchRef.current = refetch;
    }, [refetch]);

    useEffect(() => {
        tablesRef.current = tables;
    });

    useEffect(() => {
        onDeleteRef.current = onDelete;
    }, [onDelete]);

    useEffect(() => {
        busyRef.current = busy;
        if (!busy) replayPendingRef.current();
    }, [busy]);

    const invalidate = useCallback(() => {
        requestSeqRef.current++;
    }, []);

    const tablesKey = JSON.stringify(tables);

    useEffect(() => {
        activeRef.current = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        let fallbackTimer: ReturnType<typeof setInterval> | undefined;

        const clearScheduled = () => {
            if (timer) {
                clearTimeout(timer);
                timer = undefined;
            }
        };

        const runRefetch = () => {
            // A direct refresh (fallback tick, visibility replay) must cancel
            // any armed coalescing timeout, or that timeout would fire right
            // after and violate the minimum refresh interval.
            clearScheduled();
            if (busyRef.current) {
                // Defer without consuming the rate limit; replayPending runs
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

        const schedule = (delay: number) => {
            clearScheduled();
            timer = setTimeout(() => {
                timer = undefined;
                if (document.visibilityState !== "visible") {
                    pendingRef.current = true;
                    return;
                }
                runRefetch();
            }, delay);
        };

        const scheduleRefresh = () => {
            // Keep an already armed timer instead of rescheduling it, so a
            // continuous stream of events cannot postpone the refresh forever.
            // Later events simply coalesce into the existing deadline.
            if (timer) return;
            schedule(Math.max(COALESCE_MS, minIntervalMs - (Date.now() - lastRefreshAtRef.current)));
        };

        const replayPending = () => {
            if (!pendingRef.current || document.visibilityState !== "visible" || busyRef.current) return;
            if (Date.now() - lastRefreshAtRef.current < minIntervalMs) {
                scheduleRefresh();
                return;
            }
            runRefetch();
        };
        replayPendingRef.current = replayPending;

        const onVisibilityChange = () => {
            if (document.visibilityState === "visible") replayPending();
        };
        document.addEventListener("visibilitychange", onVisibilityChange);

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
                    pendingRef.current = true;
                    if (!timer) scheduleRefresh();
                    return;
                }
                runRefetch();
            }, fallbackIntervalMs);
        }

        const supabase = createClient();
        // Unique topics per table/effect setup avoid reusing a channel that is
        // still leaving after an unmount/remount (or React StrictMode replay).
        const channels = subscribeToTables(
            supabase,
            channelName,
            tablesRef.current,
            scheduleRefresh,
            (table, oldRecord) => {
                // A refresh that started before this DELETE may still contain
                // the row; cancel its result so it cannot restore the row that
                // is removed locally below. The coalesced refresh scheduled by
                // `refresh()` then reconciles from fresh data.
                requestSeqRef.current++;
                onDeleteRef.current?.(table, oldRecord);
            },
        );

        return () => {
            activeRef.current = false;
            requestSeqRef.current++;
            clearScheduled();
            if (fallbackTimer) clearInterval(fallbackTimer);
            document.removeEventListener("visibilitychange", onVisibilityChange);
            channels.forEach((channel) => { void supabase.removeChannel(channel); });
        };
        // refetch, tables, and busy are read through refs so the subscription
        // is not torn down on their identity changes. tablesKey re-subscribes
        // only when the table list content changes.
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [channelName, tablesKey, minIntervalMs, fallbackIntervalMs]);

    return { invalidate };
}
