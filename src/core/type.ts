import type { Locator, Page } from "playwright";
import type { ProxyConfig } from "../config.js";

/**
 * Twitter APIレスポンスの型定義 (必要な部分のみ)
 * tweet_results.result のうち、TweetWithVisibilityResults の外側を剥がした後のツイート本体
 */
export type TweetDetail = {
    rest_id?: string;
    legacy?: {
        created_at: string;
        full_text: string;
        extended_entities?: {
            media: {
                type: "video" | "photo" | "animated_gif";
                video_info?: {
                    variants: {
                        bitrate?: number;
                        url: string;
                    }[];
                };
            }[];
        };
    };
    /** 長文ポストの全文 (legacy.full_text は途中で切れている) */
    note_tweet?: {
        note_tweet_results?: {
            result?: {
                text?: string;
            };
        };
    };
    /** 著者 (2025 年以降は core、それ以前は legacy に screen_name / name がある) */
    core?: {
        user_results?: {
            result?: {
                core?: { screen_name?: string; name?: string };
                legacy?: { screen_name?: string; name?: string };
            };
        };
    };
};

/**
 * 各保存処理で使うコンテキスト情報をまとめた型
 */
export type SaveContext = {
    article: Locator; //
    page: Page;
    saveDir: string;
    tweetDetail?: TweetDetail; // APIから取得したツイート詳細
    proxy?: ProxyConfig; // 動画ダウンロード (ffmpeg) にも使うプロキシ設定
};
