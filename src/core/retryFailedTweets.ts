import { countResult } from "./runStats.js";
import { describeError, saveTweetData } from "./saveTweetData.js";
import { waitForTweetDetail } from "./waitForTweetDetail.js";

import type { Page } from "playwright";
import type { AppConfig, ProxyConfig } from "../config.js";
import type { ITweetRepository } from "../interfaces/ITweetRepository.js";
import type { RunStats } from "./runStats.js";
import type { TweetDetail } from "./type.js";

/** ツイート詳細ページで対象ツイートの要素が出るまで待つ時間 (削除済みツイートで長く待たないよう短めにする) */
const ARTICLE_WAIT_TIMEOUT_MS = 30000;

type RetryFailedTweetsArgs = {
    /** 処理した件数の足し込み先 (途中で例外が出ても、それまでの件数が残る) */
    stats: RunStats;
    page: Page;
    tweetRepository: ITweetRepository;
    tweetDetailCache: Map<string, TweetDetail>;
    saveDir: string;
    gotoOptions: AppConfig["goto"];
    proxy?: ProxyConfig;
    /** この回数以上失敗したツイートは再処理しない */
    maxAttempts: number;
};

/**
 * 前回までに失敗したツイートを、ツイート詳細ページを開いて再処理する
 * ブックマーク一覧のスクロールで届かない古いツイートも再処理できるよう、スキャンより先に実行する
 *
 * 戻り値は今回再処理を試みたツイート ID の集合。呼び出し側はこれを
 * スクロール側に渡し、同じ実行の中で再遭遇して二重に処理・失敗カウント
 * しないようにする (1回のスキャンで attempts が2増えるのを防ぐ)
 */
export const retryFailedTweets = async (args: RetryFailedTweetsArgs): Promise<ReadonlySet<string>> => {
    const { stats, page, tweetRepository, tweetDetailCache, saveDir, gotoOptions, proxy, maxAttempts } = args;

    const failures = await tweetRepository.listRetryableFailures(maxAttempts);
    const attemptedTweetIds = new Set(failures.map((failure) => failure.tweetId));
    if (failures.length === 0) return attemptedTweetIds;

    console.log(`前回までに失敗した ${failures.length} 件のツイートを再処理します`);

    for (const [i, failure] of failures.entries()) {
        const { tweetId } = failure;
        const statusUrl = `https://x.com/i/status/${tweetId}`;
        console.log(`[再処理 ${i + 1}/${failures.length}] ${statusUrl} (これまでの失敗 ${failure.attempts} 回: ${failure.error})`);

        try {
            await page.goto(statusUrl, { waitUntil: gotoOptions.waitUntil, timeout: gotoOptions.timeoutMs });

            // 詳細ページの対象ツイート (返信元や返信ではないもの) は、自身の URL へのリンクに投稿日時を持つ
            const article = page
                .locator('article[data-testid="tweet"]')
                .filter({ has: page.locator(`a[href$="/status/${tweetId}"] time`) })
                .first();
            await article.waitFor({ timeout: ARTICLE_WAIT_TIMEOUT_MS });

            const tweetDetail = await waitForTweetDetail(page, tweetDetailCache, tweetId);
            if (!tweetDetail) {
                throw new Error("API からツイート詳細を取得できませんでした");
            }

            // 失敗は saveTweetData が failures に記録する
            const result = await saveTweetData({
                article,
                tweetRepository,
                page,
                saveDir,
                tweetDetail,
                proxy,
                tweetId,
                tweetUrl: failure.url ?? statusUrl,
            });
            countResult(stats, result);
        } catch (error) {
            console.error(`ツイート (${tweetId}) の再処理に失敗しました:`, describeError(error));
            await tweetRepository.recordFailure(tweetId, { error: describeError(error) });
            stats.failed++;
        }
    }
    return attemptedTweetIds;
};
