import type { SaveTweetDataResult } from "./saveTweetData.js";

/**
 * 1 回の実行で処理したツイートの件数
 */
export type RunStats = {
    /** 新たに保存した件数 (リトライ成功を含む) */
    saved: number;
    /** 失敗して failures に記録した件数 */
    failed: number;
    /** 前回までに失敗していて、今回保存できた件数 */
    recovered: number;
    /** ブックマーク一覧のスクロールで観測したツイートの総数 (ユニーク ID 数) */
    detected: number;
};

export const createRunStats = (): RunStats => ({ saved: 0, failed: 0, recovered: 0, detected: 0 });

/**
 * 処理結果を件数に足し込む
 */
export const countResult = (stats: RunStats, result: SaveTweetDataResult): void => {
    if (result.status === "saved") {
        stats.saved++;
        if (result.recovered) stats.recovered++;
    } else if (result.status === "failed") {
        stats.failed++;
    }
};
