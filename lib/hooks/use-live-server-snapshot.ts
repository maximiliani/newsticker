"use client";

import { useCallback, useEffect, useRef, useState } from "react";

export interface SnapshotMeta {
    /** Server timestamp (ms) of when the snapshot read started; used to order snapshots. */
    loadedAt: number;
    /** Set on fallback payloads after a failed load, so they never overwrite good data. */
    failed?: boolean;
}

interface CommitOptions {
    /** Rejects the result when a newer request or invalidation has superseded this one. */
    isCurrent?: () => boolean;
    /** Additional caller-side validity check (for example matching the active date range). */
    isValid?: () => boolean;
}

/**
 * Keeps a live copy of a server-rendered snapshot ordered by server start
 * time. Newer server props are adopted after mount; client refetches commit
 * only when they are the latest request and newer than the current snapshot.
 */
export function useLiveServerSnapshot<T extends SnapshotMeta>(initial: T) {
    const [snapshot, setSnapshot] = useState(initial);
    const latestLoadedAtRef = useRef(initial.failed ? 0 : initial.loadedAt);

    // Adopt only server snapshots newer than the latest applied snapshot, so a
    // stale render cannot overwrite a newer client refresh. A failed snapshot
    // must not overwrite good data.
    useEffect(() => {
        if (initial.failed || initial.loadedAt <= latestLoadedAtRef.current) return;
        latestLoadedAtRef.current = initial.loadedAt;
        setSnapshot(initial);
    }, [initial]);

    const commit = useCallback((fresh: T, options?: CommitOptions) => {
        if (options?.isCurrent && !options.isCurrent()) return;
        if (options?.isValid && !options.isValid()) return;
        if (fresh.failed || fresh.loadedAt <= latestLoadedAtRef.current) return;
        latestLoadedAtRef.current = fresh.loadedAt;
        setSnapshot(fresh);
    }, []);

    /** Applies a local optimistic change, e.g. removing a deleted row immediately. */
    const update = useCallback((updater: (current: T) => T) => {
        setSnapshot((current) => updater(current));
    }, []);

    return { snapshot, commit, update };
}
