import { countResult } from "./runStats.js";
import { describeError, saveTweetData } from "./saveTweetData.js";
import { waitForTweetDetail } from "./waitForTweetDetail.js";

import type { Page } from "playwright";
import type { AppConfig, ProxyConfig } from "../config.js";
import type { ITweetRepository } from "../interfaces/ITweetRepository.js";
import type { RunStats } from "./runStats.js";
import type { TweetDetail } from "./type.js";

const BOOKMARKS_URL = "https://x.com/i/bookmarks";
const DETAIL_TIMEOUT_ERROR = "API からツイート詳細を取得できませんでした";

type RunScrapingLoopArgs = {
    /** 処理した件数の足し込み先 (途中で例外が出ても、それまでの件数が残る) */
    stats: RunStats;
    page: Page; //
    tweetRepository: ITweetRepository;
    tweetDetailCache: Map<string, TweetDetail>;
    saveDir: string;
    gotoOptions: AppConfig["goto"];
    proxy?: ProxyConfig;
};

/**
 * メインのスクレイピングループを実行する
 */
export const runScrapingLoop = async (args: RunScrapingLoopArgs): Promise<void> => {
    const { stats, page, tweetRepository, tweetDetailCache, saveDir, gotoOptions, proxy } = args;

    const processedTweetIds = new Set<string>();
    // 詳細情報が取れずに後回しにしたツイート (ID -> URL)。最後まで取れなければ失敗として記録する
    const detailMissingTweets = new Map<string, string>();

    // X は load イベントまでが重いため、既定では DOMContentLoaded で遷移完了とみなし、
    // タイムラインの描画はツイート要素の出現待ちで担保する
    await page.goto(BOOKMARKS_URL, { waitUntil: gotoOptions.waitUntil, timeout: gotoOptions.timeoutMs });
    await page.waitForSelector('article[data-testid="tweet"]', { timeout: gotoOptions.timeoutMs });

    console.log("ブックマークのスクロールと処理を開始します");
    let lastTranslateY = -1;

    // 最大200サイクルまでスクロール
    for (let i = 0; i < 200; i++) {
        const articles = await page.locator('//article[@data-testid="tweet" and not(ancestor::article[@data-testid="tweet"])]').all();
        console.log(`スクロールサイクル (${i + 1}回目): ${articles.length}件のツイートを検出`);

        for (const article of articles) {
            let tweetId = "";
            let tweetUrl: string | undefined;
            try {
                const linkElement = article.locator('a[href*="/status/"]').first();
                const href = await linkElement.getAttribute("href", { timeout: 5000 });
                tweetId = href ? href.split("/status/")[1].split("/")[0] : "";

                if (!href || !tweetId || processedTweetIds.has(tweetId)) continue;
                tweetUrl = `https://x.com${href}`;

                // キャッシュにない場合、API応答を少し待つ
                const tweetDetail = await waitForTweetDetail(page, tweetDetailCache, tweetId);

                if (!tweetDetail) {
                    console.warn(`ツイート (${tweetId}) の詳細情報取得がタイムアウトしました`);
                    detailMissingTweets.set(tweetId, tweetUrl);
                    continue;
                }

                processedTweetIds.add(tweetId);
                detailMissingTweets.delete(tweetId);

                // ツイートの保存処理を実行 (失敗は saveTweetData が failures に記録する)
                const result = await saveTweetData({
                    article,
                    tweetRepository,
                    page,
                    saveDir,
                    tweetDetail: tweetDetail,
                    proxy,
                    tweetId,
                    tweetUrl,
                });
                countResult(stats, result);
            } catch (error) {
                if (error instanceof Error && error.name === "TimeoutError") {
                    console.warn("タイムアウト: 構造が異なるか、読み込みが遅い要素をスキップしました");
                    continue; // タイムアウトエラーは無視して次のツイートへ
                }
                console.error("ツイート処理中の予期せぬエラー:", error);
                if (tweetId && !processedTweetIds.has(tweetId)) {
                    processedTweetIds.add(tweetId);
                    detailMissingTweets.delete(tweetId);
                    await tweetRepository.recordFailure(tweetId, { url: tweetUrl, error: describeError(error) });
                    stats.failed++;
                }
            }
        }

        await page.keyboard.press("End");
        await page.waitForTimeout(2000);

        const lastCell = page.locator('div[data-testid="cellInnerDiv"]').last();
        if ((await lastCell.count()) === 0) {
            console.log("cellInnerDiv が見つからないため、スクロールを終了します");
            break;
        }
        const style = await lastCell.getAttribute("style");
        const translateY = style ? parseInt(style.match(/translateY\((\d+)px\)/)?.[1] ?? "-1", 10) : -1;

        if (translateY !== -1 && translateY === lastTranslateY) {
            console.log("ページの終端に到達したと判断します");
            break;
        }
        lastTranslateY = translateY;
    }

    // 最後まで詳細情報が取れなかったツイートを、次回の再処理のために記録する
    for (const [tweetId, tweetUrl] of detailMissingTweets) {
        if (await tweetRepository.isProcessed(tweetId)) continue;
        console.warn(`ツイート (${tweetId}) は詳細情報が取得できなかったため、失敗として記録します`);
        await tweetRepository.recordFailure(tweetId, { url: tweetUrl, error: DETAIL_TIMEOUT_ERROR });
        stats.failed++;
    }
};
