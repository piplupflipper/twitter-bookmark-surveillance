import type { TweetDetail } from "./type.js";

/**
 * API のツイート詳細から本文を取り出す
 * 長文ポストは legacy.full_text が途中で切れているため note_tweet の全文を優先する
 * @returns 本文と取得元。本文が無ければ undefined
 */
export const getFullText = (tweetDetail?: TweetDetail): { text: string; source: "note_tweet" | "legacy" } | undefined => {
    const noteText = tweetDetail?.note_tweet?.note_tweet_results?.result?.text;
    if (noteText) return { text: noteText, source: "note_tweet" };

    const legacyText = tweetDetail?.legacy?.full_text;
    if (legacyText) return { text: legacyText, source: "legacy" };

    return undefined;
};

/**
 * API のツイート詳細から著者のハンドル (screen_name) と表示名を取り出す
 */
export const getAuthor = (tweetDetail?: TweetDetail): { handle?: string; name?: string } => {
    const user = tweetDetail?.core?.user_results?.result;
    return {
        handle: user?.core?.screen_name ?? user?.legacy?.screen_name,
        name: user?.core?.name ?? user?.legacy?.name,
    };
};

/**
 * API のツイート詳細から投稿日時を ISO 8601 (UTC) で取り出す
 * legacy.created_at は "Wed Oct 10 20:19:24 +0000 2018" 形式
 */
export const getCreatedAt = (tweetDetail?: TweetDetail): string | undefined => {
    const createdAt = tweetDetail?.legacy?.created_at;
    if (!createdAt) return undefined;
    const date = new Date(createdAt);
    return Number.isNaN(date.getTime()) ? undefined : date.toISOString();
};
