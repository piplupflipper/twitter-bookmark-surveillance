import fs from "node:fs/promises";
import path from "node:path";

import { chromium } from "playwright";
import { loadConfig } from "./config.js";
import { parseAndCacheTweets } from "./core/parseAndCacheTweets.js";
import { retryFailedTweets } from "./core/retryFailedTweets.js";
import { runScrapingLoop } from "./core/runScrapingLoop.js";
import { createRunStats } from "./core/runStats.js";
import { createSqliteTweetRepositoryImpl } from "./infrastructure/SqliteTweetRepositoryImpl.js";
import { loadAuthState } from "./lib/loadAuthState.js";

import type { Browser, BrowserContext } from "playwright";
import type { TweetDetail } from "./core/type.js";
import type { ITweetRepository } from "./interfaces/ITweetRepository.js";

const AUTH_FILE = "auth.json";
const SAVE_DIR = path.join(process.cwd(), "bookmarks");
const DB_FILE = path.join(SAVE_DIR, "bookmarks.sqlite");

const main = async () => {
    const config = loadConfig();
    if (config.proxy) {
        console.log(`プロキシ経由で接続します: ${config.proxy.server}${config.proxy.username ? " (認証あり)" : ""}`);
    }
    if (config.ignoreHTTPSErrors) {
        console.warn("IGNORE_HTTPS_ERRORS が有効です TLS 証明書エラーを無視して接続します");
    }

    await fs.mkdir(SAVE_DIR, { recursive: true });

    const tweetRepository: ITweetRepository = createSqliteTweetRepositoryImpl(DB_FILE, { mediaDir: SAVE_DIR });
    let isShuttingDown = false;

    // クリーンアップ処理
    const handleExitSignal = async (browser: Browser) => {
        if (isShuttingDown) return;
        isShuttingDown = true;
        console.log("\n終了シグナルを検知しました DBとブラウザを閉じます...");
        tweetRepository.close();
        await browser.close();
        console.log("クリーンアップが完了しました");
        process.exit(0);
    };

    const browser = await chromium.launch({ headless: true, proxy: config.proxy });
    process.on("SIGINT", () => handleExitSignal(browser));
    process.on("SIGTERM", () => handleExitSignal(browser));

    let context: BrowserContext;
    try {
        const storageState = await loadAuthState(AUTH_FILE);
        context = await browser.newContext({ storageState, ignoreHTTPSErrors: config.ignoreHTTPSErrors });
    } catch (error) {
        console.error(`${AUTH_FILE} の読み込みに失敗しました`, error);
        await browser.close();
        return;
    }

    const page = await context.newPage();
    page.setDefaultTimeout(60000); // 60秒
    const tweetDetailCache = new Map<string, TweetDetail>();

    // APIレスポンスを監視してツイート詳細をキャッシュ
    page.on("response", async (response) => {
        const url = response.url();
        if (!url.includes("/i/api/graphql/") || !(url.includes("Bookmarks") || url.includes("TweetDetail"))) return;

        try {
            const json = await response.json();
            parseAndCacheTweets(json, tweetDetailCache);
        } catch {
            // JSONパースエラー等
            console.warn(`[API Response Parse Error] URL: ${response.url()}`);
        }
    });

    // 前回までに失敗したツイートを再処理してから、スクレイピング＆保存ループを実行
    const stats = createRunStats();
    const loopArgs = { stats, page, tweetRepository, tweetDetailCache, saveDir: SAVE_DIR, gotoOptions: config.goto, proxy: config.proxy };
    try {
        const alreadyAttemptedTweetIds = await retryFailedTweets({ ...loopArgs, maxAttempts: config.retryMaxAttempts });
        await runScrapingLoop({ ...loopArgs, alreadyAttemptedTweetIds, stopAfterProcessedStreak: config.stopAfterProcessedStreak });
    } catch (error) {
        console.error("スクレイピング処理中にエラーが発生しました:", error);
        await page.screenshot({ path: "error_screenshot.png" });
    } finally {
        if (!isShuttingDown) {
            const failures = await tweetRepository.countFailures(config.retryMaxAttempts);
            console.log(
                [
                    "処理が完了しました",
                    `  検出総数 (一覧で観測): ${stats.detected} 件`,
                    `  処理済み (新規保存): ${stats.saved} 件`,
                    `  失敗: ${stats.failed} 件`,
                    `  リトライ成功: ${stats.recovered} 件`,
                    `  失敗記録の残り: ${failures.total} 件 (うち再処理の上限 ${config.retryMaxAttempts} 回に達したもの ${failures.exhausted} 件)`,
                ].join("\n"),
            );
            tweetRepository.close();
            await browser.close();
            process.exit(0);
        }
    }
};

main();
