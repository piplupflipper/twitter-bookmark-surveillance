import type { Page } from "playwright";
import type { TweetDetail } from "./type.js";

/**
 * API 応答からキャッシュされるツイート詳細を、最大 retries 秒待って返す
 * @returns 取得できなければ undefined
 */
export const waitForTweetDetail = async (
    page: Page, //
    tweetDetailCache: Map<string, TweetDetail>,
    tweetId: string,
    retries = 5,
): Promise<TweetDetail | undefined> => {
    let tweetDetail = tweetDetailCache.get(tweetId);
    for (let retry = 0; !tweetDetail && retry < retries; retry++) {
        await page.waitForTimeout(1000); // 1秒待機
        tweetDetail = tweetDetailCache.get(tweetId);
    }
    return tweetDetail;
};
