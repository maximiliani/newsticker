export const INSTAGRAM_PAGE_SIZE = 12;

export interface IGPostMedia {
    type: "image" | "video";
    /** Best available URL, resolved server-side (local CDN copy when downloaded, otherwise the Instagram URL). */
    url: string;
    /** Original Instagram URL, kept as fallback when the local copy is used. */
    fallbackUrl?: string;
    /** Poster frame for videos. */
    posterUrl?: string;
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

export interface InstagramFeedPage {
    posts: IGPostData[];
    hasMore: boolean;
    nextCursor: InstagramFeedCursor | null;
}
