"use client";

import { IGPost } from "@/features/instagram/components/instagram-post";
import { loadInstagramAccounts, loadInstagramPage } from "@/features/instagram/services/feed-actions";
import type { InstagramFeedPage } from "@/features/instagram/services/feed-types";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { useCoalescedRealtimeRefresh, type RefreshContext } from "@/lib/hooks/use-coalesced-refresh";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Button } from "@/components/ui/button";
import RefreshInstagramFeedsButton from "@/features/instagram/components/refresh-instagram-feeds-button";

interface IgFeedClientProps {
    initialPage: InstagramFeedPage;
    availableUsers: string[];
    initialAccountsLoadedAt: number;
}

export function IgFeedClient({ initialPage, availableUsers: initialAvailableUsers, initialAccountsLoadedAt }: IgFeedClientProps) {
    const t = useTranslations("Instagram");
    const [page, setPage] = useState(initialPage);
    const [availableUsers, setAvailableUsers] = useState(initialAvailableUsers);
    const [selected, setSelected] = useState<string[]>([]);
    const [error, setError] = useState(false);
    const [loading, setLoading] = useState(false);
    const [retry, setRetry] = useState(0);
    const sentinel = useRef<HTMLDivElement>(null);
    const scrollRoot = useRef<HTMLDivElement>(null);
    const requestId = useRef(0);
    const loadingRef = useRef(false);
    const selectionKey = selected.join("\0");
    const previousSelectionKeyRef = useRef(selectionKey);
    const latestPageLoadedAtRef = useRef(initialPage.loadedAt);
    const latestAccountsLoadedAtRef = useRef(initialAccountsLoadedAt);

    // Adopt updated server-provided account lists only when their query
    // started later than the latest applied snapshot, so a stale render cannot
    // overwrite a fresher background fetch.
    useEffect(() => {
        if (initialAccountsLoadedAt <= latestAccountsLoadedAtRef.current) return;
        latestAccountsLoadedAtRef.current = initialAccountsLoadedAt;
        setAvailableUsers(initialAvailableUsers);
    }, [initialAvailableUsers, initialAccountsLoadedAt]);

    /**
     * Loads the first page for the given account filter. Background refreshes
     * (realtime, safety net, visibility replay) pass `silent` so a transient
     * failure does not flip the shared error state, which would disable
     * infinite scrolling while the displayed page is still usable. Only
     * user-initiated loads surface errors.
     */
    const loadFirstPage = useCallback((users: string[], options?: { silent?: boolean; isCurrent?: () => boolean }) => {
        const silent = options?.silent ?? false;
        const id = ++requestId.current;
        const isStillCurrent = () => id === requestId.current && (options?.isCurrent?.() ?? true);
        loadingRef.current = true;
        setLoading(true);
        // Silent (background) attempts leave an existing user-facing error
        // intact and only clear it once a refresh actually succeeds.
        if (!silent) setError(false);
        loadInstagramPage(null, users)
            .then((result) => {
                if (!isStillCurrent()) return;
                latestPageLoadedAtRef.current = result.loadedAt;
                setPage(result);
                setError(false);
            })
            .catch((err) => {
                console.error("Failed to load Instagram feed:", err);
                if (!silent && isStillCurrent()) setError(true);
            })
            .finally(() => {
                // Release the shared loading/busy state based on the request
                // slot alone: a background refresh invalidated by a realtime
                // DELETE must still settle so the pending refresh can run.
                if (id === requestId.current) {
                    loadingRef.current = false;
                    setLoading(false);
                }
            });
    }, []);

    const reloadInitial = useCallback((options?: { silent?: boolean; isCurrent?: () => boolean }) => {
        loadFirstPage(selected, options);
    }, [loadFirstPage, selected]);

    useEffect(() => {
        if (selectionKey) {
            previousSelectionKeyRef.current = selectionKey;
            return;
        }
        const clearedSelection = !!previousSelectionKeyRef.current;
        previousSelectionKeyRef.current = "";
        if (clearedSelection) {
            // Returning to "All" after a selection: refetch a current unfiltered
            // page instead of restoring the stale mount-time server snapshot.
            loadFirstPage([]);
        }
    }, [selectionKey, loadFirstPage]);

    // Adopt a genuinely newer server-rendered first page (for example after
    // a router.refresh), ordered by read-start timestamp so a delayed server
    // render cannot overwrite fresher live-refreshed data.
    useEffect(() => {
        if (initialPage.loadedAt <= latestPageLoadedAtRef.current) return;
        latestPageLoadedAtRef.current = initialPage.loadedAt;
        if (selectionKey) return;
        requestId.current++;
        loadingRef.current = false;
        setLoading(false);
        setError(false);
        setPage(initialPage);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [initialPage]);

    useEffect(() => {
        if (!selectionKey) return;
        loadFirstPage(selectionKey.split("\0"));
        return () => { requestId.current++; };
    }, [selectionKey, retry, loadFirstPage]);

    const loadMore = useCallback(async () => {
        if (loadingRef.current || !page.hasMore || error) return;
        loadingRef.current = true;
        setLoading(true);
        const id = requestId.current;
        try {
            const next = await loadInstagramPage(page.nextCursor, selected);
            if (id !== requestId.current) return;
            setPage((previous) => {
                const seen = new Set(previous.posts.map((post) => post.id));
                return {
                    posts: [...previous.posts, ...next.posts.filter((post) => !seen.has(post.id))],
                    hasMore: next.hasMore,
                    nextCursor: next.nextCursor,
                    loadedAt: previous.loadedAt,
                };
            });
        } catch (err) {
            console.error("Failed to load more Instagram posts:", err);
            if (id === requestId.current) setError(true);
        } finally {
            if (id === requestId.current) {
                loadingRef.current = false;
                setLoading(false);
            }
        }
    }, [page.hasMore, page.nextCursor, selected, error]);

    useEffect(() => {
        const el = sentinel.current;
        if (!el || !page.hasMore || error) return;
        const observer = new IntersectionObserver((entries) => {
            if (entries[0].isIntersecting) void loadMore();
        }, { root: scrollRoot.current, rootMargin: "300px" });
        observer.observe(el);
        return () => observer.disconnect();
        // `loading` is included so the observer is recreated (and reports its
        // current intersection state) after a load finishes — otherwise a
        // failed load with the sentinel still visible would stall pagination.
    }, [loadMore, page.hasMore, error, loading]);

    // Background refetch: posts plus the account filter options, so newly
    // connected or removed accounts appear/disappear without a page reload.
    const refetchInBackground = useCallback(async ({ isCurrent }: RefreshContext) => {
        reloadInitial({ silent: true, isCurrent });
        try {
            const accounts = await loadInstagramAccounts();
            if (isCurrent() && accounts.loadedAt > latestAccountsLoadedAtRef.current) {
                latestAccountsLoadedAtRef.current = accounts.loadedAt;
                setAvailableUsers(accounts.usernames);
            }
        } catch (err) {
            console.error("Failed to refresh Instagram accounts:", err);
        }
    }, [reloadInitial]);

    // Remove deleted posts from the displayed list immediately; the coalesced
    // refetch below reconciles the rest of the page afterwards.
    const handleDelete = useCallback((table: string, oldRecord: Record<string, unknown>) => {
        if (table !== "instagram_posts") return;
        // `instagram_posts.id` is BIGINT: the app loads it as text, while
        // realtime DELETE payloads deliver it as a number, so accept both.
        const rawId = oldRecord.id;
        if (typeof rawId !== "string" && typeof rawId !== "number") return;
        setPage((previous) => {
            const matches = previous.posts.filter((post) =>
                typeof rawId === "string" ? post.id === rawId : Number(post.id) === rawId);
            // Numeric IDs above Number.MAX_SAFE_INTEGER can round onto another
            // post; only remove an unambiguous match and let the coalesced
            // refetch reconcile anything else.
            if (matches.length !== 1) return previous;
            const removed = matches[0];
            return {
                ...previous,
                posts: previous.posts.filter((post) => post !== removed),
            };
        });
    }, []);

    useCoalescedRealtimeRefresh({
        refetch: refetchInBackground,
        channelName: "instagram_posts_changes",
        tables: ["instagram_posts", "instagram_post_media", "instagram_accounts"],
        onDelete: handleDelete,
        // A user-initiated filter load or pagination request may be in flight.
        // Defer background refreshes instead of superseding or dropping them;
        // the hook replays once loading settles.
        busy: loading,
    });

    return (
        <div className="flex flex-col h-full w-full min-w-0 overflow-hidden">
            <div className="flex justify-between items-center p-4 border-b flex-shrink-0 relative">
                <h1 className="text-xl font-bold">{t("feedTitle")}</h1>
                <ToggleGroup variant="outline" type="multiple" orientation="horizontal"
                    value={selected.length ? selected : ["all"]}
                    onValueChange={(value) => {
                        if (value.includes("all") && selected.length) setSelected([]);
                        else if (value.includes("all")) setSelected(value.filter((item) => item !== "all"));
                        else setSelected(value);
                    }} className="flex flex-wrap gap-2">
                    <ToggleGroupItem value="all" aria-label={t("all")}>{t("all")}</ToggleGroupItem>
                    {availableUsers.map((username) => (
                        <ToggleGroupItem key={username} value={username} aria-label={username}>
                            {username}
                        </ToggleGroupItem>
                    ))}
                </ToggleGroup>
                <RefreshInstagramFeedsButton />
            </div>
            <div ref={scrollRoot} className="flex-1 overflow-y-auto min-w-0">
                {!loading && !error && page.posts.length === 0 && <p className="p-4">{t("noPosts")}</p>}
                <div className="grid auto-rows-max gap-2 p-2"
                    style={{ gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 16rem), 1fr))" }}>
                    {page.posts.map((post) => (
                        <div className="max-h-96 h-96 w-full" key={post.id}>
                            <IGPost post={post} />
                        </div>
                    ))}
                </div>
                {page.hasMore && <div ref={sentinel} className="h-8" />}
                {error && <div className="p-2" role="alert">
                    <p>{t("loadError")}</p>
                    <Button variant="outline" onClick={() => { setError(false); if (selected.length) setRetry((value) => value + 1); else reloadInitial(); }}>
                        {t("retry")}
                    </Button>
                </div>}
            </div>
        </div>
    );
}
