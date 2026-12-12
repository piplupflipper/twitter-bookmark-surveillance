import { findUnaccountedTweetIds } from "./observedTweets.js";
import { createProcessedStreakTracker } from "./processedStreak.js";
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
const PROCESS_TIMEOUT_ERROR = "ツイート処理中にタイムアウトしました";
const UNACCOUNTED_ERROR = "スクロールで検出したが処理されなかったため、再処理対象として記録しました";

/** 終端判定: スクロール位置と検出数がこの回数連続で変わらなければ終端とみなす */
const STABLE_CYCLES_TO_FINISH = 2;
/** スクロールの最大サイクル数 (暴走防止) */
const MAX_SCROLL_CYCLES = 1000;

type RunScrapingLoopArgs = {
    /** 処理した件数の足し込み先 (途中で例外が出ても、それまでの件数が残る) */
    stats: RunStats;
    page: Page; //
    tweetRepository: ITweetRepository;
    tweetDetailCache: Map<string, TweetDetail>;
    saveDir: string;
    gotoOptions: AppConfig["goto"];
    proxy?: ProxyConfig;
    /** 同じ実行の再処理フェーズで既に試みたツイート ID。再遭遇しても再処理しない */
    alreadyAttemptedTweetIds?: ReadonlySet<string>;
    /**
     * 直近のみスキャン: 処理済みツイートにこの回数連続で遭遇したら
     * スクロールを打ち切る。未設定なら全量スキャンする
     */
    stopAfterProcessedStreak?: number;
};

/**
 * メインのスクレイピングループを実行する
 */
export const runScrapingLoop = async (args: RunScrapingLoopArgs): Promise<void> => {
    const { stats, page, tweetRepository, tweetDetailCache, saveDir, gotoOptions, proxy, alreadyAttemptedTweetIds, stopAfterProcessedStreak } = args;

    // 直近のみスキャン用: 処理済みの連続遭遇数を数える (一覧は新しい順)
    const streakTracker = createProcessedStreakTracker(stopAfterProcessedStreak);

    // 再処理フェーズで試み済みのものは、スクロールで再遭遇しても処理し直さない
    // (失敗カウントが1回のスキャンで2増えるのを防ぐ。結果は確定済みとして扱う)
    const processedTweetIds = new Set<string>(alreadyAttemptedTweetIds);
    // スクロール中に観測したすべてのツイート (ID -> URL)。処理結果との突き合わせに使う
    const observedTweetUrls = new Map<string, string>();
    // 保存・スキップ・失敗記録など、結果が確定したツイート
    const accountedTweetIds = new Set<string>(alreadyAttemptedTweetIds);
    // 詳細情報が取れずに後回しにしたツイート (ID -> URL と理由)。最後まで取れなければ失敗として記録する
    const detailMissingTweets = new Map<string, { url: string; error: string }>();

    // X は load イベントまでが重いため、既定では DOMContentLoaded で遷移完了とみなし、
    // タイムラインの描画はツイート要素の出現待ちで担保する
    await page.goto(BOOKMARKS_URL, { waitUntil: gotoOptions.waitUntil, timeout: gotoOptions.timeoutMs });
    await page.waitForSelector('article[data-testid="tweet"]', { timeout: gotoOptions.timeoutMs });

    console.log("ブックマークのスクロールと処理を開始します");
    let lastTranslateY = -1;
    let lastObservedCount = -1;
    let stableCycles = 0;

    let reachedProcessedStreak = false;
    for (let i = 0; i < MAX_SCROLL_CYCLES && !reachedProcessedStreak; i++) {
        const articles = await page.locator('//article[@data-testid="tweet" and not(ancestor::article[@data-testid="tweet"])]').all();

        for (const article of articles) {
            if (reachedProcessedStreak) break;
            let tweetId = "";
            let tweetUrl: string | undefined;
            try {
                const linkElement = article.locator('a[href*="/status/"]').first();
                const href = await linkElement.getAttribute("href", { timeout: 5000 });
                tweetId = href ? href.split("/status/")[1].split("/")[0] : "";

                if (!href || !tweetId) continue;
                tweetUrl = `https://x.com${href}`;
                observedTweetUrls.set(tweetId, tweetUrl);

                if (processedTweetIds.has(tweetId)) continue;

                // 処理済みのツイートは詳細の到着を待たずにスキップする
                // (saveTweetData 内の処理済みチェックと同じ判定を先に行い、待ち時間を省く)
                if (await tweetRepository.isProcessed(tweetId)) {
                    processedTweetIds.add(tweetId);
                    accountedTweetIds.add(tweetId);
                    if (streakTracker.recordProcessed()) {
                        reachedProcessedStreak = true;
                        console.log(`処理済みツイートに ${streakTracker.streak} 件連続で遭遇したため、直近のみスキャンとしてここで打ち切ります`);
                    }
                    continue;
                }

                // 未処理ツイートが見つかったので連続数をリセットする
                streakTracker.recordUnprocessed();

                // キャッシュにない場合、API応答を少し待つ
                const tweetDetail = await waitForTweetDetail(page, tweetDetailCache, tweetId);

                if (!tweetDetail) {
                    console.warn(`ツイート (${tweetId}) の詳細情報取得がタイムアウトしました`);
                    detailMissingTweets.set(tweetId, { url: tweetUrl, error: DETAIL_TIMEOUT_ERROR });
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
                accountedTweetIds.add(tweetId);
            } catch (error) {
                if (error instanceof Error && error.name === "TimeoutError") {
                    // 読み込みが遅い要素は黙って捨てず、失敗として記録して次回の再処理対象にする
                    console.warn("タイムアウト: 構造が異なるか、読み込みが遅い要素をスキップしました");
                    if (tweetId && tweetUrl && !processedTweetIds.has(tweetId)) {
                        detailMissingTweets.set(tweetId, { url: tweetUrl, error: PROCESS_TIMEOUT_ERROR });
                    }
                    continue;
                }
                console.error("ツイート処理中の予期せぬエラー:", error);
                if (tweetId && !processedTweetIds.has(tweetId)) {
                    processedTweetIds.add(tweetId);
                    detailMissingTweets.delete(tweetId);
                    await tweetRepository.recordFailure(tweetId, { url: tweetUrl, error: describeError(error) });
                    accountedTweetIds.add(tweetId);
                    stats.failed++;
                }
            }
        }

        console.log(`スクロールサイクル (${i + 1}回目): ${articles.length}件のツイートを検出 (累計ユニーク ${observedTweetUrls.size}件)`);
        if (reachedProcessedStreak) break;

        // 一覧は仮想リストのため、End キーで終端まで跳ぶと画面を通過したツイートが
        // DOM に現れないまま取りこぼされる。1画面ずつ進めて全ツイートを DOM に通す
        await page.evaluate(() => window.scrollBy(0, window.innerHeight));
        await page.waitForTimeout(1500);

        const lastCell = page.locator('div[data-testid="cellInnerDiv"]').last();
        if ((await lastCell.count()) === 0) {
            console.log("cellInnerDiv が見つからないため、スクロールを終了します");
            break;
        }
        const style = await lastCell.getAttribute("style");
        const translateY = style ? parseInt(style.match(/translateY\((\d+)px\)/)?.[1] ?? "-1", 10) : -1;

        // 終端ではスクロール位置も新規検出も止まる。読み込みの遅れによる
        // 一時的な停止と区別するため、連続で安定した場合だけ終端と判断する
        if (translateY !== -1 && translateY === lastTranslateY && observedTweetUrls.size === lastObservedCount) {
            stableCycles++;
            if (stableCycles >= STABLE_CYCLES_TO_FINISH) {
                console.log("ページの終端に到達したと判断します");
                break;
            }
        } else {
            stableCycles = 0;
        }
        lastTranslateY = translateY;
        lastObservedCount = observedTweetUrls.size;
    }

    // 最後まで詳細情報が取れなかったツイートを、次回の再処理のために記録する
    for (const [tweetId, missing] of detailMissingTweets) {
        accountedTweetIds.add(tweetId);
        if (await tweetRepository.isProcessed(tweetId)) continue;
        console.warn(`ツイート (${tweetId}) は詳細情報が取得できなかったため、失敗として記録します`);
        await tweetRepository.recordFailure(tweetId, { url: missing.url, error: missing.error });
        stats.failed++;
    }

    // 観測したのに保存も失敗記録もされなかったツイート (取りこぼし) を失敗として記録する
    stats.detected = observedTweetUrls.size;
    const unaccountedTweetIds = findUnaccountedTweetIds({ observed: observedTweetUrls.keys(), accounted: accountedTweetIds });
    for (const tweetId of unaccountedTweetIds) {
        if (await tweetRepository.isProcessed(tweetId)) continue;
        console.warn(`ツイート (${tweetId}) を検出しましたが処理されなかったため、失敗として記録します`);
        await tweetRepository.recordFailure(tweetId, { url: observedTweetUrls.get(tweetId), error: UNACCOUNTED_ERROR });
        stats.failed++;
    }
    if (unaccountedTweetIds.length > 0) {
        console.warn(`検出した ${stats.detected} 件のうち ${unaccountedTweetIds.length} 件が未処理でした (失敗として記録済み)`);
    }
};
