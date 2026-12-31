import type { ResolvedMedia } from "@/lib/MediaUtils";

export const INSTAGRAM_PAGE_SIZE = 12;

export interface IGPostMedia extends ResolvedMedia {
    type: "image" | "video";
}

export interface IGPostData {
    id: string;
    username: string;
    userAvatar: string;
    location?: string;
    media: IGPostMedia[];
    caption?: string;
    postedAt: Date;
}

export interface InstagramFeedCursor {
    timestamp: number;
    id: string;
}

export interface InstagramAccountsSnapshot {
    usernames: string[];
    /** Server timestamp (ms) of when the accounts query started. */
    loadedAt: number;
}

export interface InstagramFeedPage {
    posts: IGPostData[];
    hasMore: boolean;
    nextCursor: InstagramFeedCursor | null;
    /** Server timestamp (ms) of when the page query started. */
    loadedAt: number;
}
