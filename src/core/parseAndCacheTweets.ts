import type { TweetDetail } from "./type.js";

/**
 * tweet_results.result を TweetWithVisibilityResults などの外側から剥がす
 * 外側の型では legacy などが result.tweet の下にある
 */
// biome-ignore lint/suspicious/noExplicitAny: API レスポンスは型を持たない
const unwrapTweetResult = (result: any): any => {
    return result?.tweet ?? result;
};

/**
 * Bookmarks / TweetDetail API のレスポンスを解析し、ツイート情報をキャッシュに保存する
 * @param json - APIレスポンスのJSON
 * @param cache - ツイート情報を保存するMap
 */
export const parseAndCacheTweets = (
    json: any, //
    cache: Map<string, TweetDetail>,
): void => {
    const instructions =
        json.data?.bookmark_timeline_v2?.timeline?.instructions ?? // Bookmarks
        json.data?.threaded_conversation_with_injections_v2?.instructions; // TweetDetail (ツイート詳細ページ)
    if (!instructions) return;

    for (const instruction of instructions) {
        if (instruction.type !== "TimelineAddEntries") continue;

        const entries = instruction.entries;
        if (!entries) continue;

        for (const entry of entries) {
            if (!entry.entryId?.startsWith("tweet-")) continue;

            const tweetId = entry.entryId.replace("tweet-", "");
            const tweetResult = unwrapTweetResult(entry.content?.itemContent?.tweet_results?.result);

            if (tweetId && tweetResult) {
                cache.set(tweetId, tweetResult);
            }
        }
    }
};
